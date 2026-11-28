-- New self-signups can register with a Talenta ID and wait for Admin review.
-- Existing ACTIVE/INACTIVE users and their allocation access are unchanged.

alter type public.user_status add value if not exists 'PENDING';

notify pgrst, 'reload schema';
