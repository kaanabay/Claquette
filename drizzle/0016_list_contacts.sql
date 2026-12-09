-- A third visibility for personal lists between private and public: "kişilerim", the people who share a
-- group with the owner (signed in). A new enum value; existing lists keep theirs.
ALTER TYPE "public"."list_visibility" ADD VALUE 'contacts' BEFORE 'public';