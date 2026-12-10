-- =============================================================================
-- Campus Lost & Found Registry — Private Chat, Moderation & Admin RLS Policies
-- =============================================================================
-- Run in Supabase SQL Editor (or via psql against DIRECT_URL) AFTER
-- `npx prisma migrate deploy --schema=prisma/schema.prisma`.
-- Idempotent and safe to re-run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Non-recursive Security Definer Helper for Conversation Membership
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_conversation_participant(conv_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_participants
    WHERE conversation_id = conv_id
      AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.conversation_has_report(conv_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.message_reports
    WHERE conversation_id = conv_id
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Updated `public.items` Policies (Expanded Lifecycle Statuses)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "items_insert_authenticated_own" ON public.items;
DROP POLICY IF EXISTS "items_update_owner_restricted" ON public.items;

CREATE POLICY "items_insert_authenticated_own"
  ON public.items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = created_by_id
    AND status IN ('Open'::public."ItemStatus", 'Active'::public."ItemStatus")
  );

-- Owners can edit their own active/open/matched items, archive, or mark returned/closed,
-- but cannot forge Claimed or override admin moderation statuses.
CREATE POLICY "items_update_owner_restricted"
  ON public.items
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = created_by_id
    AND status IN ('Open'::public."ItemStatus", 'Active'::public."ItemStatus", 'Matched'::public."ItemStatus")
  )
  WITH CHECK (
    auth.uid() = created_by_id
    AND status IN ('Open'::public."ItemStatus", 'Active'::public."ItemStatus", 'Matched'::public."ItemStatus", 'Archived'::public."ItemStatus", 'Closed'::public."ItemStatus")
  );

-- -----------------------------------------------------------------------------
-- 3. `public.conversations` RLS (Participants Only; Admin Only When Reported)
-- -----------------------------------------------------------------------------
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "conversations_select_participants" ON public.conversations;
DROP POLICY IF EXISTS "conversations_select_admin_reported_only" ON public.conversations;
DROP POLICY IF EXISTS "conversations_update_participant_resolve" ON public.conversations;
DROP POLICY IF EXISTS "conversations_update_admin_reported" ON public.conversations;

CREATE POLICY "conversations_select_participants"
  ON public.conversations
  FOR SELECT
  TO authenticated
  USING (public.is_conversation_participant(id));

-- Admins cannot read arbitrary private student conversations; only reported ones
CREATE POLICY "conversations_select_admin_reported_only"
  ON public.conversations
  FOR SELECT
  TO authenticated
  USING (public.is_admin() AND public.conversation_has_report(id));

CREATE POLICY "conversations_update_participant_resolve"
  ON public.conversations
  FOR UPDATE
  TO authenticated
  USING (public.is_conversation_participant(id))
  WITH CHECK (
    public.is_conversation_participant(id)
    AND status IN ('Active'::public."ConversationStatus", 'Resolved'::public."ConversationStatus")
  );

CREATE POLICY "conversations_update_admin_reported"
  ON public.conversations
  FOR UPDATE
  TO authenticated
  USING (public.is_admin() AND public.conversation_has_report(id))
  WITH CHECK (public.is_admin() AND public.conversation_has_report(id));

REVOKE ALL ON public.conversations FROM anon;
GRANT SELECT, UPDATE ON public.conversations TO authenticated;
GRANT ALL ON public.conversations TO service_role;

-- -----------------------------------------------------------------------------
-- 4. `public.conversation_participants` RLS
-- -----------------------------------------------------------------------------
ALTER TABLE public.conversation_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_participants FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "participants_select_member" ON public.conversation_participants;
DROP POLICY IF EXISTS "participants_update_own" ON public.conversation_participants;

CREATE POLICY "participants_select_member"
  ON public.conversation_participants
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_conversation_participant(conversation_id)
  );

CREATE POLICY "participants_update_own"
  ON public.conversation_participants
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.conversation_participants FROM anon;
GRANT SELECT, UPDATE ON public.conversation_participants TO authenticated;
GRANT ALL ON public.conversation_participants TO service_role;

-- -----------------------------------------------------------------------------
-- 5. `public.messages` RLS (Strictly Participants Only)
-- -----------------------------------------------------------------------------
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "messages_select_participants_only" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_active_participant" ON public.messages;

CREATE POLICY "messages_select_participants_only"
  ON public.messages
  FOR SELECT
  TO authenticated
  USING (public.is_conversation_participant(conversation_id));

CREATE POLICY "messages_insert_active_participant"
  ON public.messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND char_length(trim(body)) BETWEEN 1 AND 2000
    AND public.is_conversation_participant(conversation_id)
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = conversation_id
        AND c.status = 'Active'::public."ConversationStatus"
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.conversation_participants cp
      WHERE cp.conversation_id = conversation_id
        AND cp.is_blocked = TRUE
    )
  );

REVOKE ALL ON public.messages FROM anon;
GRANT SELECT, INSERT ON public.messages TO authenticated;
GRANT ALL ON public.messages TO service_role;

-- -----------------------------------------------------------------------------
-- 6. `public.message_reports` RLS
-- -----------------------------------------------------------------------------
ALTER TABLE public.message_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reports FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "message_reports_select_own_or_admin" ON public.message_reports;
DROP POLICY IF EXISTS "message_reports_insert_participant" ON public.message_reports;
DROP POLICY IF EXISTS "message_reports_update_admin" ON public.message_reports;

CREATE POLICY "message_reports_select_own_or_admin"
  ON public.message_reports
  FOR SELECT
  TO authenticated
  USING (reporter_id = auth.uid() OR public.is_admin());

CREATE POLICY "message_reports_insert_participant"
  ON public.message_reports
  FOR INSERT
  TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND public.is_conversation_participant(conversation_id)
  );

CREATE POLICY "message_reports_update_admin"
  ON public.message_reports
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.message_reports FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.message_reports TO authenticated;
GRANT ALL ON public.message_reports TO service_role;

-- -----------------------------------------------------------------------------
-- 7. `public.admin_audit_logs` & `public.user_deletion_jobs` RLS (Admin Only)
-- -----------------------------------------------------------------------------
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_logs_select_admin_only" ON public.admin_audit_logs;
CREATE POLICY "audit_logs_select_admin_only"
  ON public.admin_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

REVOKE ALL ON public.admin_audit_logs FROM anon;
GRANT SELECT ON public.admin_audit_logs TO authenticated;
GRANT ALL ON public.admin_audit_logs TO service_role;

ALTER TABLE public.user_deletion_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_deletion_jobs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deletion_jobs_select_admin_only" ON public.user_deletion_jobs;
CREATE POLICY "deletion_jobs_select_admin_only"
  ON public.user_deletion_jobs
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

REVOKE ALL ON public.user_deletion_jobs FROM anon;
GRANT SELECT ON public.user_deletion_jobs TO authenticated;
GRANT ALL ON public.user_deletion_jobs TO service_role;

-- -----------------------------------------------------------------------------
-- 8. Enable Supabase Realtime for Messages, Conversations & Notifications
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
