import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  listMyChatsApi,
  getChatByIdApi,
  sendChatMessageApi,
  markChatReadApi,
  resolveChatApi,
  toggleBlockChatApi,
  reportChatMessageApi,
} from '../services/api';
import { supabase } from '../lib/supabase';
import StatusBadge from '../components/StatusBadge';
import './Chats.css';

function Chats() {
  const { id: routeChatId } = useParams();
  const navigate = useNavigate();

  const [conversations, setConversations] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');

  const [selectedChatId, setSelectedChatId] = useState('');
  const activeId = routeChatId || selectedChatId || conversations[0]?.id || '';
  const [activeConv, setActiveConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState('');

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [actionMsg, setActionMsg] = useState('');
  const [actionErr, setActionErr] = useState('');

  const [reportTargetMsgId, setReportTargetMsgId] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  const messagesEndRef = useRef(null);

  const loadConversationList = useCallback(async (silent = false) => {
    if (!silent) {
      await Promise.resolve();
      setListLoading(true);
    }
    setListError('');
    try {
      const data = await listMyChatsApi();
      const list = Array.isArray(data?.conversations) ? data.conversations : [];
      setConversations(list);
    } catch (err) {
      if (!silent) setListError(err.message || 'Unable to load conversations.');
    } finally {
      if (!silent) setListLoading(false);
    }
  }, []);

  const loadActiveThread = useCallback(
    async (chatId, silent = false) => {
      if (!chatId) {
        setActiveConv(null);
        setMessages([]);
        return;
      }
      if (!silent) {
        await Promise.resolve();
        setThreadLoading(true);
        setThreadError('');
      }
      try {
        const data = await getChatByIdApi(chatId);
        setActiveConv(data?.conversation || null);
        setMessages(Array.isArray(data?.messages) ? data.messages : []);
        setConversations((prev) =>
          prev.map((c) => (c.id === chatId ? { ...c, unreadCount: 0 } : c))
        );
      } catch (err) {
        if (!silent) setThreadError(err.message || 'Unable to load conversation.');
      } finally {
        if (!silent) setThreadLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    let mounted = true;
    if (mounted) {
      loadConversationList();
    }
    return () => {
      mounted = false;
    };
  }, [loadConversationList]);

  useEffect(() => {
    if (activeId) {
      loadActiveThread(activeId);
    }
  }, [activeId, loadActiveThread]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeId]);

  // Real-time updates via Supabase Realtime + light polling fallback
  useEffect(() => {
    if (!activeId) return undefined;

    let channel = null;
    if (supabase && typeof supabase.channel === 'function') {
      channel = supabase
        .channel(`chat-messages-${activeId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'messages',
            filter: `conversation_id=eq.${activeId}`,
          },
          () => {
            loadActiveThread(activeId, true);
            loadConversationList(true);
            markChatReadApi(activeId).catch(() => {});
          }
        )
        .subscribe();
    }

    const pollInterval = setInterval(() => {
      loadActiveThread(activeId, true);
      loadConversationList(true);
    }, 8000);

    return () => {
      clearInterval(pollInterval);
      if (channel && supabase && typeof supabase.removeChannel === 'function') {
        supabase.removeChannel(channel);
      }
    };
  }, [activeId, loadActiveThread, loadConversationList]);

  const handleSelectConversation = (convId) => {
    setSelectedChatId(convId);
    setActionMsg('');
    setActionErr('');
    navigate(`/chat/${convId}`);
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    const content = draft.trim();
    if (!content || !activeId) return;

    setSending(true);
    setActionErr('');
    setActionMsg('');
    try {
      const created = await sendChatMessageApi(activeId, content);
      if (created) {
        setMessages((prev) => [...prev, created]);
      }
      setDraft('');
      loadConversationList(true);
    } catch (err) {
      setActionErr(err.message || 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleResolveChat = async () => {
    if (!activeId) return;
    if (
      !window.confirm(
        'Mark this conversation as Resolved? Choose OK if the item handoff or coordination is complete.'
      )
    ) {
      return;
    }
    setActionErr('');
    setActionMsg('');
    try {
      const res = await resolveChatApi(activeId, false);
      setActionMsg(res?.message || 'Conversation marked as resolved.');
      await loadActiveThread(activeId, true);
      await loadConversationList(true);
    } catch (err) {
      setActionErr(err.message || 'Failed to mark conversation as resolved.');
    }
  };

  const handleToggleBlock = async () => {
    if (!activeId || !activeConv) return;
    const nextBlocked = !activeConv.isBlockedByMe;
    setActionErr('');
    setActionMsg('');
    try {
      const res = await toggleBlockChatApi(activeId, nextBlocked);
      setActionMsg(res?.message || 'Updated conversation block setting.');
      await loadActiveThread(activeId, true);
      await loadConversationList(true);
    } catch (err) {
      setActionErr(err.message || 'Failed to update block status.');
    }
  };

  const openReportModal = (messageId = null) => {
    setReportTargetMsgId(messageId);
    setReportReason('');
    setReportDetails('');
    setReportOpen(true);
  };

  const handleSubmitReport = async (e) => {
    e.preventDefault();
    if (!activeId || reportReason.trim().length < 3) {
      setActionErr('Please enter a brief reason (at least 3 characters).');
      return;
    }

    setReportSubmitting(true);
    setActionErr('');
    try {
      const res = await reportChatMessageApi(activeId, {
        messageId: reportTargetMsgId,
        reason: reportReason.trim(),
        details: reportDetails.trim() || null,
      });
      setReportOpen(false);
      setActionMsg(res?.message || 'Report submitted for administrator moderation.');
    } catch (err) {
      setActionErr(err.message || 'Failed to submit moderation report.');
    } finally {
      setReportSubmitting(false);
    }
  };

  const formatTime = (iso) => {
    if (!iso) return '';
    return new Date(iso).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  const canSend =
    activeConv &&
    activeConv.status === 'Active' &&
    !activeConv.isBlockedByMe &&
    !activeConv.isBlockedByPeer;

  return (
    <main className="page chats-page">
      <div className="chats-shell">
        {/* Conversation List Sidebar */}
        <aside className={`chats-sidebar${activeId && routeChatId ? ' chats-sidebar--mobile-hidden' : ''}`}>
          <div className="chats-sidebar-header">
            <h1 className="chats-heading">💬 Match Chats</h1>
            <p className="chats-privacy-hint">
              Private student conversations for AI-matched items. Emails stay hidden.
            </p>
          </div>

          {listError && <p className="chats-error">{listError}</p>}

          {listLoading ? (
            <p className="chats-muted">Loading conversations…</p>
          ) : conversations.length === 0 ? (
            <div className="chats-empty-box">
              <p>No active match conversations yet.</p>
              <p className="chats-muted">
                Conversations are automatically unlocked when an AI match meets the similarity threshold.
              </p>
              <Link to="/items" className="btn btn--outline" style={{ marginTop: '0.5rem' }}>
                Browse Campus Items
              </Link>
            </div>
          ) : (
            <ul className="chats-list">
              {conversations.map((conv) => {
                const isSelected = conv.id === activeId;
                const snapshot = conv.itemSnapshot || {};
                const title =
                  conv.myRole === 'lost_reporter'
                    ? snapshot.foundTitle || snapshot.lostTitle || 'Matched Item'
                    : snapshot.lostTitle || snapshot.foundTitle || 'Matched Item';

                return (
                  <li key={conv.id}>
                    <button
                      type="button"
                      className={`chats-list-item${isSelected ? ' chats-list-item--active' : ''}`}
                      onClick={() => handleSelectConversation(conv.id)}
                    >
                      <div className="chats-list-top">
                        <strong className="chats-peer-name">{conv.peer?.displayName}</strong>
                        {conv.unreadCount > 0 && (
                          <span className="chats-unread-pill">{conv.unreadCount}</span>
                        )}
                      </div>
                      <div className="chats-list-item-title">{title}</div>
                      <div className="chats-list-meta">
                        <StatusBadge status={conv.status} size="sm" />
                        {conv.matchScore !== null && (
                          <span className="chats-score-chip">{conv.matchScore}% match</span>
                        )}
                      </div>
                      {conv.lastMessage?.preview && (
                        <p className="chats-last-preview">
                          {conv.lastMessage.isMine ? 'You: ' : ''}
                          {conv.lastMessage.preview}
                        </p>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Active Chat Thread */}
        <section className={`chats-thread${!activeId ? ' chats-thread--empty' : ''}`}>
          {!activeId ? (
            <div className="chats-empty-box">
              <p>Select a conversation to view messages and coordinate safely on campus.</p>
            </div>
          ) : threadLoading ? (
            <div className="chats-empty-box">
              <p>Loading messages…</p>
            </div>
          ) : threadError ? (
            <div className="chats-empty-box">
              <p className="chats-error">{threadError}</p>
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => navigate('/chats')}
              >
                ← Back to Chats
              </button>
            </div>
          ) : activeConv ? (
            <>
              <header className="chats-thread-header">
                <div className="chats-thread-title-group">
                  <button
                    type="button"
                    className="chats-mobile-back"
                    onClick={() => navigate('/chats')}
                  >
                    ← Back
                  </button>
                  <div>
                    <div className="chats-thread-top-row">
                      <h2 className="chats-thread-peer">{activeConv.peer?.displayName}</h2>
                      <span className="chats-role-chip">{activeConv.peer?.roleLabel}</span>
                      <StatusBadge status={activeConv.status} size="sm" />
                    </div>
                    <p className="chats-thread-items">
                      Lost: <strong>{activeConv.itemSnapshot?.lostTitle || 'Item'}</strong>
                      {' · '}
                      Found: <strong>{activeConv.itemSnapshot?.foundTitle || 'Item'}</strong>
                      {activeConv.matchScore !== null && ` (${activeConv.matchScore}% match)`}
                    </p>
                  </div>
                </div>

                <div className="chats-thread-actions">
                  {activeConv.lostItemId && (
                    <Link to={`/item/${activeConv.lostItemId}`} className="btn btn--outline chats-action-btn">
                      Lost Report
                    </Link>
                  )}
                  {activeConv.foundItemId && (
                    <Link to={`/item/${activeConv.foundItemId}`} className="btn btn--outline chats-action-btn">
                      Found Report
                    </Link>
                  )}
                  {activeConv.status === 'Active' && (
                    <button
                      type="button"
                      className="btn btn--primary chats-action-btn"
                      onClick={handleResolveChat}
                    >
                      ✓ Mark Resolved
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn--outline chats-action-btn"
                    onClick={handleToggleBlock}
                  >
                    {activeConv.isBlockedByMe ? 'Unblock User' : '🚫 Block'}
                  </button>
                  <button
                    type="button"
                    className="btn btn--outline chats-action-btn"
                    onClick={() => openReportModal(null)}
                  >
                    ⚑ Report
                  </button>
                </div>
              </header>

              {(actionMsg || actionErr) && (
                <div className={`chats-banner ${actionErr ? 'chats-banner--err' : 'chats-banner--ok'}`}>
                  {actionErr || actionMsg}
                </div>
              )}

              <div className="chats-messages-feed">
                <div className="chats-safety-notice">
                  🔒 Privacy Notice: Emails and phone numbers are never shared automatically. Coordinate handoffs in public campus areas (e.g., Library Help Desk or Main Gate Security).
                </div>

                {messages.length === 0 ? (
                  <p className="chats-muted" style={{ textAlign: 'center', marginTop: '2rem' }}>
                    No messages yet. Say hello and verify identifying details safely!
                  </p>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`chats-bubble-row${msg.isMine ? ' chats-bubble-row--mine' : ''}`}
                    >
                      <div className={`chats-bubble${msg.isMine ? ' chats-bubble--mine' : ''}`}>
                        <div className="chats-bubble-meta">
                          <span>
                            {msg.isMine ? 'You' : msg.senderDisplayName} ({msg.senderRoleLabel})
                          </span>
                          <span>{formatTime(msg.createdAt)}</span>
                        </div>
                        <p className={`chats-bubble-text${msg.isHidden ? ' chats-bubble-hidden' : ''}`}>
                          {msg.content}
                        </p>
                        {!msg.isMine && !msg.isHidden && (
                          <button
                            type="button"
                            className="chats-msg-report-btn"
                            onClick={() => openReportModal(msg.id)}
                          >
                            Report message
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              {reportOpen && (
                <form className="chats-report-box" onSubmit={handleSubmitReport}>
                  <h3>Report Conversation / Message to Campus Admin</h3>
                  <p className="chats-muted">
                    Only reported conversations become visible to moderators, and every inspection is audit-logged.
                  </p>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Reason (e.g. Harassment, spam, suspicious request)"
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    maxLength={120}
                    required
                  />
                  <textarea
                    className="form-control"
                    rows={2}
                    placeholder="Additional details (optional)"
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    maxLength={1000}
                  />
                  <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn--outline"
                      onClick={() => setReportOpen(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn btn--primary"
                      disabled={reportSubmitting}
                    >
                      {reportSubmitting ? 'Submitting…' : 'Submit Report'}
                    </button>
                  </div>
                </form>
              )}

              <form className="chats-composer" onSubmit={handleSendMessage}>
                {!canSend ? (
                  <p className="chats-muted" style={{ margin: 0 }}>
                    {activeConv.status !== 'Active'
                      ? `Messaging is closed because this conversation is ${activeConv.status}.`
                      : activeConv.isBlockedByMe
                      ? 'You blocked this conversation. Click Unblock User to resume.'
                      : 'Messaging is currently restricted by the other participant.'}
                  </p>
                ) : (
                  <>
                    <input
                      type="text"
                      className="form-control chats-input"
                      placeholder="Write a message about item verification or campus pickup..."
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      maxLength={2000}
                      disabled={sending}
                    />
                    <button
                      type="submit"
                      className="btn btn--primary"
                      disabled={sending || !draft.trim()}
                    >
                      {sending ? 'Sending…' : 'Send'}
                    </button>
                  </>
                )}
              </form>
            </>
          ) : null}
        </section>
      </div>
    </main>
  );
}

export default Chats;
