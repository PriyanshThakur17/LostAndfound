-- =============================================================================
-- Campus Lost & Found Registry — Member 2 RLS & Private Storage Policies
-- Author: Pukhraj (Member 2 in Sequential Handover)
-- =============================================================================
-- Run this SQL script in Supabase SQL Editor (or via psql against DIRECT_URL)
-- AFTER running `npx prisma migrate deploy` and `supabase/rls_and_auth_link.sql`.
-- Safe to re-run (idempotent). Does NOT modify Parth's `profiles` policies.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Enforce Private Storage Bucket Configuration (`campus-items`)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'campus-items',
      'campus-items',
      FALSE,
      5242880,
      ARRAY['image/jpeg', 'image/png', 'image/webp']
    )
    ON CONFLICT (id) DO UPDATE
      SET public = FALSE,
          file_size_limit = 5242880,
          allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Private Storage Object Policies (`storage.objects` for `campus-items`)
-- -----------------------------------------------------------------------------
-- Objects are stored under `items/<user_id>/<filename>`.
-- Bucket remains PRIVATE; backend issues short-lived signed URLs via service_role.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS "campus_items_insert_own" ON storage.objects;
    DROP POLICY IF EXISTS "campus_items_select_own_or_admin" ON storage.objects;
    DROP POLICY IF EXISTS "campus_items_update_own_or_admin" ON storage.objects;
    DROP POLICY IF EXISTS "campus_items_delete_own_or_admin" ON storage.objects;

    CREATE POLICY "campus_items_insert_own"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'campus-items'
        AND (storage.foldername(name))[1] = 'items'
        AND (storage.foldername(name))[2] = auth.uid()::text
      );

    CREATE POLICY "campus_items_select_own_or_admin"
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'campus-items'
        AND (
          (
            (storage.foldername(name))[1] = 'items'
            AND (storage.foldername(name))[2] = auth.uid()::text
          )
          OR public.is_admin()
        )
      );

    CREATE POLICY "campus_items_update_own_or_admin"
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'campus-items'
        AND (
          (
            (storage.foldername(name))[1] = 'items'
            AND (storage.foldername(name))[2] = auth.uid()::text
          )
          OR public.is_admin()
        )
      )
      WITH CHECK (
        bucket_id = 'campus-items'
        AND (
          (
            (storage.foldername(name))[1] = 'items'
            AND (storage.foldername(name))[2] = auth.uid()::text
          )
          OR public.is_admin()
        )
      );

    CREATE POLICY "campus_items_delete_own_or_admin"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'campus-items'
        AND (
          (
            (storage.foldername(name))[1] = 'items'
            AND (storage.foldername(name))[2] = auth.uid()::text
          )
          OR public.is_admin()
        )
      );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Row Level Security for `public.items`
-- -----------------------------------------------------------------------------
ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "items_select_public" ON public.items;
DROP POLICY IF EXISTS "items_insert_authenticated_own" ON public.items;
DROP POLICY IF EXISTS "items_update_owner_or_admin" ON public.items;
DROP POLICY IF EXISTS "items_update_owner_restricted" ON public.items;
DROP POLICY IF EXISTS "items_update_admin" ON public.items;
DROP POLICY IF EXISTS "items_delete_owner_or_admin" ON public.items;

CREATE POLICY "items_select_public"
  ON public.items
  FOR SELECT
  TO anon, authenticated
  USING (TRUE);

CREATE POLICY "items_insert_authenticated_own"
  ON public.items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = created_by_id
    AND status = 'Open'::public."ItemStatus"
  );

-- Owners may edit their own Open items or archive them, but cannot set Claimed or reopen
CREATE POLICY "items_update_owner_restricted"
  ON public.items
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = created_by_id
    AND status = 'Open'::public."ItemStatus"
  )
  WITH CHECK (
    auth.uid() = created_by_id
    AND status IN ('Open'::public."ItemStatus", 'Archived'::public."ItemStatus")
  );

CREATE POLICY "items_update_admin"
  ON public.items
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "items_delete_owner_or_admin"
  ON public.items
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = created_by_id
    OR public.is_admin()
  );

REVOKE ALL ON public.items FROM anon;
GRANT SELECT ON public.items TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.items TO authenticated;
GRANT ALL ON public.items TO service_role;

-- -----------------------------------------------------------------------------
-- 4. Row Level Security for `public.claims`
-- -----------------------------------------------------------------------------
ALTER TABLE public.claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claims FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "claims_select_involved_or_admin" ON public.claims;
DROP POLICY IF EXISTS "claims_insert_claimant_pending" ON public.claims;
DROP POLICY IF EXISTS "claims_update_owner_or_admin" ON public.claims;
DROP POLICY IF EXISTS "claims_delete_admin" ON public.claims;

CREATE POLICY "claims_select_involved_or_admin"
  ON public.claims
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = claimant_id
    OR EXISTS (
      SELECT 1
      FROM public.items i
      WHERE i.id = item_id
        AND i.created_by_id = auth.uid()
    )
    OR public.is_admin()
  );

CREATE POLICY "claims_insert_claimant_pending"
  ON public.claims
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = claimant_id
    AND status = 'Pending'::public."ClaimStatus"
    AND reviewed_by_id IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.items i
      WHERE i.id = item_id
        AND i.status = 'Open'::public."ItemStatus"
        AND i.created_by_id <> auth.uid()
    )
  );

CREATE POLICY "claims_update_owner_or_admin"
  ON public.claims
  FOR UPDATE
  TO authenticated
  USING (
    claimant_id <> auth.uid()
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1
        FROM public.items i
        WHERE i.id = item_id
          AND i.created_by_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    claimant_id <> auth.uid()
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1
        FROM public.items i
        WHERE i.id = item_id
          AND i.created_by_id = auth.uid()
      )
    )
  );

CREATE POLICY "claims_delete_admin"
  ON public.claims
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

REVOKE ALL ON public.claims FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.claims TO authenticated;
GRANT ALL ON public.claims TO service_role;

-- -----------------------------------------------------------------------------
-- 5. Row Level Security for `public.notifications`
-- -----------------------------------------------------------------------------
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
DROP POLICY IF EXISTS "notifications_admin_all" ON public.notifications;

CREATE POLICY "notifications_select_own"
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "notifications_update_own"
  ON public.notifications
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "notifications_admin_all"
  ON public.notifications
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.notifications FROM anon;
GRANT SELECT, UPDATE ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;

-- -----------------------------------------------------------------------------
-- 6. Row Level Security for `public.lost_found_matches`
-- -----------------------------------------------------------------------------
ALTER TABLE public.lost_found_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lost_found_matches FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "matches_select_involved_or_admin" ON public.lost_found_matches;
DROP POLICY IF EXISTS "matches_admin_manage" ON public.lost_found_matches;

CREATE POLICY "matches_select_involved_or_admin"
  ON public.lost_found_matches
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.items i
      WHERE (i.id = lost_item_id OR i.id = found_item_id)
        AND i.created_by_id = auth.uid()
    )
  );

CREATE POLICY "matches_admin_manage"
  ON public.lost_found_matches
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.lost_found_matches FROM anon;
GRANT SELECT ON public.lost_found_matches TO authenticated;
GRANT ALL ON public.lost_found_matches TO service_role;
