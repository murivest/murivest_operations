// src/lib/profilePhoto.ts
// Murivest · Passport photo as profile photo
//
// The passport photo uploaded on the engagement form (private
// `staff-documents` bucket) doubles as the staff member's profile photo:
// a copy is placed in the public `avatars` bucket at
// `<user_id>/profile.<ext>` and its public URL — cache-busted with `?v=` —
// is stored on `profiles.avatar_url`. Requires migration
// 20261212000005_passport_photo_as_profile_photo.sql (avatar_url column +
// avatars bucket). Callers treat failures as non-fatal so engagement-form
// submission still works before that migration is applied.

import { supabase } from "@/integrations/supabase/client";
import { newTables } from "./queries";

const DOC_BUCKET = "staff-documents";
const AVATAR_BUCKET = "avatars";

/**
 * Copies the passport photo to the profile photo and returns the new
 * `avatar_url`. Pass the freshly selected `file` when the user just chose
 * one; otherwise the existing private passport-photo object is copied.
 */
export async function syncPassportPhotoToProfile(
  userId: string,
  passportPath: string,
  file?: File | null,
): Promise<string> {
  let blob: Blob;
  let ext: string;
  let contentType: string;
  if (file) {
    blob = file;
    ext = (file.name.split(".").pop() || "jpg").toLowerCase();
    contentType = file.type || "image/jpeg";
  } else {
    const { data, error } = await supabase.storage.from(DOC_BUCKET).download(passportPath);
    if (error) throw new Error(`Could not read the passport photo (${error.message}).`);
    blob = data;
    ext = (passportPath.split(".").pop() || "jpg").toLowerCase();
    contentType = data.type || "image/jpeg";
  }

  const avatarPath = `${userId}/profile.${ext}`;
  const { error: uploadError } = await supabase.storage.from(AVATAR_BUCKET).upload(avatarPath, blob, {
    upsert: true,
    contentType,
  });
  if (uploadError) throw new Error(`Could not save the profile photo (${uploadError.message}).`);

  const { data: publicData } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(avatarPath);
  const avatarUrl = `${publicData.publicUrl}?v=${Date.now()}`;

  const { data, error } = await newTables
    .from("profiles")
    .update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() })
    .eq("id", userId)
    .select("id");
  if (error) throw new Error(`Could not update your profile (${error.message}).`);
  if (!data || data.length === 0) throw new Error("No profile was updated.");
  return avatarUrl;
}
