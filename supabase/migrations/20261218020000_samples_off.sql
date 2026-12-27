-- Sample listings off the public site (2026-12-18). The 5 labelled test companies stop showing in
-- search, on the home page and at their profile links. Nothing is deleted: this uses the same
-- "hidden for review" switch as a reported listing, and bp_dir_sync keeps a hidden listing unlisted.
-- To bring them back: set hidden_at = null, hidden_reason = '' and run bp_dir_sync(user_id).
update public.bp_directory
   set hidden_at = now(), hidden_reason = 'samples off', listed = false, block_reason = 'review', updated_at = now()
 where sample and hidden_at is null;
