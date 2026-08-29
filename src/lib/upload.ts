import { supabase } from "@/lib/supabase";

/**
 * Resizes and compresses an image File using HTML5 Canvas.
 * Keeps file size small (~40KB-100KB) to prevent slow uploads or database payload bloat.
 */
export const compressImageFile = async (
  file: File,
  maxWidth: number = 1200,
  maxHeight: number = 1200,
  quality: number = 0.82
): Promise<File | Blob> => {
  // If not an image or if running in non-browser env, return original file
  if (!file.type.startsWith("image/") || typeof document === "undefined") {
    return file;
  }

  // SVGs don't need raster compression
  if (file.type === "image/svg+xml") {
    return file;
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        let { width, height } = img;

        if (width > maxWidth || height > maxHeight) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(file);
          return;
        }

        // Fill background with white in case of transparent pngs being converted to jpeg
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (blob) {
              const compressedFile = new File(
                [blob],
                file.name.replace(/\.[^/.]+$/, ".jpg"),
                {
                  type: "image/jpeg",
                  lastModified: Date.now(),
                }
              );
              resolve(compressedFile);
            } else {
              resolve(file);
            }
          },
          "image/jpeg",
          quality
        );
      };
      img.onerror = () => resolve(file);
    };
    reader.onerror = () => resolve(file);
  });
};

/**
 * Converts a File or Blob object to a Base64 data URL string.
 */
export const fileToBase64 = (file: File | Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

/**
 * Checks if the Supabase Storage bucket 'product-images' is reachable and operational.
 */
export const checkStorageBucketHealth = async (): Promise<{
  available: boolean;
  message: string;
}> => {
  try {
    const { data: buckets, error } = await supabase.storage.listBuckets();
    if (error) {
      return { available: false, message: error.message };
    }
    const hasBucket = buckets?.some(
      (b) => b.name === "product-images" || b.id === "product-images"
    );
    if (!hasBucket) {
      return {
        available: false,
        message: "Bucket 'product-images' not found in Supabase Storage.",
      };
    }
    return { available: true, message: "Storage bucket active and ready." };
  } catch (err: any) {
    return {
      available: false,
      message: err?.message || "Storage check exception.",
    };
  }
};

/**
 * Uploads a file to Supabase Storage bucket 'product-images'.
 * 1. Compresses the image to keep payload lightweight (~50KB).
 * 2. Attempts upload to Supabase Storage bucket 'product-images' with a 20-second timeout.
 * 3. If storage is unavailable or bucket is missing, gracefully falls back to compressed Base64.
 */
export const uploadFileToSupabase = async (
  file: File,
  folder: string = "products"
): Promise<{ url: string; isFallback: boolean }> => {
  // 1. Compress image before upload or base64 conversion
  const processedFile = await compressImageFile(file);

  const sanitizeName = file.name
    .replace(/[^a-zA-Z0-9.-]/g, "-")
    .replace(/\.[^/.]+$/, ".jpg");
  const randomSuffix = Math.random().toString(36).substring(2, 8);
  const fileName = folder
    ? `${folder}/${Date.now()}-${randomSuffix}-${sanitizeName}`
    : `${Date.now()}-${randomSuffix}-${sanitizeName}`;

  try {
    // 20-second timeout promise
    const timeoutPromise = new Promise<{ data: null; error: Error }>((resolve) => {
      setTimeout(
        () => resolve({ data: null, error: new Error("Storage upload timeout (20s)") }),
        20000
      );
    });

    const uploadPromise = supabase.storage
      .from("product-images")
      .upload(fileName, processedFile, {
        upsert: true,
        contentType: processedFile.type || "image/jpeg",
      });

    const { data, error } = await Promise.race([uploadPromise, timeoutPromise]);

    if (error || !data) {
      console.warn(
        "Supabase storage upload failed or timed out. Using compressed base64 fallback:",
        error?.message
      );
      const base64 = await fileToBase64(processedFile);
      return { url: base64, isFallback: true };
    }

    const { data: urlData } = supabase.storage
      .from("product-images")
      .getPublicUrl(data.path);

    if (urlData?.publicUrl) {
      return { url: urlData.publicUrl, isFallback: false };
    }

    const base64 = await fileToBase64(processedFile);
    return { url: base64, isFallback: true };
  } catch (err) {
    console.warn("Storage upload exception, using compressed base64 fallback:", err);
    const base64 = await fileToBase64(processedFile);
    return { url: base64, isFallback: true };
  }
};
