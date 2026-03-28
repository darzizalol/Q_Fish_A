import { Buffer } from "node:buffer";

import { getSupabaseServiceClient } from "@/lib/supabase/server";
import { slugify } from "@/lib/qa/utils";

function extFromContentType(contentType: string | null) {
  if (!contentType) {
    return "bin";
  }

  if (contentType.includes("png")) {
    return "png";
  }

  if (contentType.includes("jpeg")) {
    return "jpg";
  }

  if (contentType.includes("json")) {
    return "json";
  }

  return "bin";
}

export async function uploadRemoteArtifact(params: {
  bucket: "qa-screenshots" | "qa-logs";
  sourceUrl: string;
  prefix: string;
}) {
  try {
    const response = await fetch(params.sourceUrl);

    if (!response.ok) {
      return {
        mimeType: null,
        path: params.sourceUrl,
        publicUrl: params.sourceUrl,
        sourceUrl: params.sourceUrl
      };
    }

    const contentType = response.headers.get("content-type");
    const arrayBuffer = await response.arrayBuffer();
    const path = `${params.prefix}/${slugify(params.sourceUrl)}.${extFromContentType(contentType)}`;

    const supabase = getSupabaseServiceClient();
    await supabase.storage
      .from(params.bucket)
      .upload(path, Buffer.from(arrayBuffer), {
        contentType: contentType ?? undefined,
        upsert: true
      });

    const { data } = supabase.storage.from(params.bucket).getPublicUrl(path);

    return {
      mimeType: contentType,
      path,
      publicUrl: data.publicUrl,
      sourceUrl: params.sourceUrl
    };
  } catch {
    return {
      mimeType: null,
      path: params.sourceUrl,
      publicUrl: params.sourceUrl,
      sourceUrl: params.sourceUrl
    };
  }
}
