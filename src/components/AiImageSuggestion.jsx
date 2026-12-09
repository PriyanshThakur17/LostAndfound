import { useState, useEffect } from 'react';
import { classifyItemImageApi } from '../services/api';

/**
 * AiImageSuggestion — Sends an uploaded image to the backend Gemini AI
 * classification endpoint and renders non-destructive suggestions that the
 * user can choose to apply or edit.
 */
function AiImageSuggestion({ imageFile, isAuthenticated, onApplySuggestions }) {
  const [loading, setLoading] = useState(false);
  const [suggestion, setSuggestion] = useState(null);
  const [error, setError] = useState('');
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let active = true;

    async function syncAndAnalyze() {
      await Promise.resolve();
      if (!active) return;

      if (!imageFile || !isAuthenticated) {
        setSuggestion(null);
        setError('');
        setLoading(false);
        setDismissed(false);
        return;
      }

      setLoading(true);
      setError('');
      setDismissed(false);
      try {
        const data = await classifyItemImageApi(imageFile);
        if (active && data) {
          setSuggestion(data);
        }
      } catch (err) {
        if (active) {
          setSuggestion(null);
          setError(
            err.message ||
              'AI suggestions are currently unavailable. You can still submit the form manually.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    syncAndAnalyze();
    return () => {
      active = false;
    };
  }, [imageFile, isAuthenticated]);

  if (!imageFile || dismissed) return null;

  if (loading) {
    return (
      <div
        role="status"
        style={{
          marginTop: '0.75rem',
          padding: '0.85rem 1rem',
          borderRadius: '10px',
          border: '1px solid #BFDBFE',
          background: '#EFF6FF',
          color: '#1E3A8A',
          fontSize: '0.9rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
        }}
      >
        <span>✨ Analyzing image with Gemini AI to suggest category and description…</span>
      </div>
    );
  }

  if (error) {
    return (
      <div
        style={{
          marginTop: '0.75rem',
          padding: '0.75rem 1rem',
          borderRadius: '10px',
          border: '1px solid #FDE68A',
          background: '#FFFBEB',
          color: '#92400E',
          fontSize: '0.85rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
        }}
      >
        <span>ℹ️ {error}</span>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          style={{
            background: 'none',
            border: 'none',
            color: '#92400E',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          Dismiss
        </button>
      </div>
    );
  }

  if (!suggestion) return null;

  const confidencePct = Math.round((suggestion.confidence || 0) * 100);

  return (
    <div
      style={{
        marginTop: '0.85rem',
        padding: '1rem',
        borderRadius: '12px',
        border: '1px solid #C7D2FE',
        background: '#F5F7FF',
        color: '#0F172A',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.5rem',
          marginBottom: '0.5rem',
        }}
      >
        <strong style={{ color: '#1E3A8A', fontSize: '0.95rem' }}>
          ✨ Gemini AI Suggestions
        </strong>
        <span
          style={{
            fontSize: '0.78rem',
            fontWeight: 600,
            padding: '0.15rem 0.55rem',
            borderRadius: '999px',
            background: '#DBEAFE',
            color: '#1E40AF',
          }}
        >
          {confidencePct}% confidence
        </span>
      </div>

      <p style={{ margin: '0.25rem 0', fontSize: '0.88rem' }}>
        <strong>Suggested Category:</strong> {suggestion.category}
      </p>
      <p style={{ margin: '0.25rem 0 0.5rem', fontSize: '0.88rem' }}>
        <strong>Suggested Description:</strong> {suggestion.description}
      </p>

      {Array.isArray(suggestion.tags) && suggestion.tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.75rem' }}>
          {suggestion.tags.map((tag) => (
            <span
              key={tag}
              style={{
                fontSize: '0.75rem',
                padding: '0.15rem 0.5rem',
                borderRadius: '999px',
                background: '#E2E8F0',
                color: '#334155',
              }}
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-primary"
          style={{ padding: '0.4rem 0.85rem', fontSize: '0.85rem' }}
          onClick={() => onApplySuggestions(suggestion)}
        >
          Apply Suggestions
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ padding: '0.4rem 0.85rem', fontSize: '0.85rem' }}
          onClick={() => setDismissed(true)}
        >
          Ignore
        </button>
      </div>
    </div>
  );
}

export default AiImageSuggestion;
