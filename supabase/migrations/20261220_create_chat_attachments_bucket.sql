-- Chat files are accessed through the participant-authorized app route.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('chat-attachments', 'chat-attachments', false, 4194304, ARRAY['application/octet-stream'])
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Compare and replace without putting the transcript in a request URL.
CREATE OR REPLACE FUNCTION public.replace_inquiry_transcript(
  p_id uuid,
  p_expected text,
  p_message text
) RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH changed AS (
    UPDATE public.product_inquiries
    SET message = p_message
    WHERE id = p_id AND message IS NOT DISTINCT FROM p_expected
    RETURNING id
  )
  SELECT EXISTS (SELECT 1 FROM changed);
$$;

REVOKE ALL ON FUNCTION public.replace_inquiry_transcript(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_inquiry_transcript(uuid, text, text) TO service_role;
