import { supabase } from "@/lib/supabase";

/**
 * Converts a File object to a Base64 data URL string.
 */
export const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

/**
 * Uploads a file to Supabase Storage bucket 'product-images'.
 * If Supabase storage is unconfigured or bucket is missing, automatically falls back to Base64 data URL.
 */
export const uploadFileToSupabase = async (
  file: File,
  folder: string = ""
): Promise<string> => {
  const sanitizeName = file.name.replace(/[^a-zA-Z0-9.-]/g, "-");
  const fileName = folder
    ? `${folder}/${Date.now()}-${sanitizeName}`
    : `${Date.now()}-${sanitizeName}`;

  try {
    const { data, error } = await supabase.storage
      .from("product-images")
      .upload(fileName, file, { upsert: true });

    if (error) {
      console.warn("Supabase storage upload failed, using base64 fallback:", error.message);
      return await fileToBase64(file);
    }

    const { data: urlData } = supabase.storage
      .from("product-images")
      .getPublicUrl(data.path);

    if (urlData?.publicUrl) {
      return urlData.publicUrl;
    }

    return await fileToBase64(file);
  } catch (err) {
    console.warn("Storage upload exception, using base64 fallback:", err);
    return await fileToBase64(file);
  }
};
