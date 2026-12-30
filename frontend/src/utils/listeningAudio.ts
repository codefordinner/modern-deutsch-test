/** Join Piper's PCM WAV segments into one seekable recording without re-encoding. */
export async function joinListeningAudio(blobs: readonly Blob[]): Promise<Blob> {
  if (!blobs.length) throw new Error('Empty audio');
  const parts: Uint8Array[] = [];
  let format: Uint8Array | null = null;
  let total = 0;
  const decoder = new TextDecoder('ascii');
  for (const blob of blobs) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    if (bytes.length < 12 || decoder.decode(bytes.subarray(0, 4)) !== 'RIFF' ||
      decoder.decode(bytes.subarray(8, 12)) !== 'WAVE' || view.getUint32(4, true) + 8 > bytes.length) {
      throw new Error('Invalid WAV');
    }
    let chunkFormat: Uint8Array | null = null;
    let data: Uint8Array | null = null;
    for (let offset = 12; offset + 8 <= bytes.length;) {
      const size = view.getUint32(offset + 4, true);
      const end = offset + 8 + size;
      if (end > bytes.length) throw new Error('Invalid WAV chunk');
      const id = decoder.decode(bytes.subarray(offset, offset + 4));
      if (id === 'fmt ') chunkFormat = bytes.slice(offset + 8, end);
      if (id === 'data') data = bytes.subarray(offset + 8, end);
      offset = end + (size % 2);
    }
    if (!chunkFormat || chunkFormat.length < 16 || new DataView(chunkFormat.buffer).getUint16(0, true) !== 1 ||
      !data?.length) throw new Error('Unsupported WAV');
    if (format && (format.length !== chunkFormat.length || format.some((value, i) => value !== chunkFormat[i]))) {
      throw new Error('Incompatible WAV formats');
    }
    format = chunkFormat;
    parts.push(data);
    total += data.length;
  }
  const fmt = format!;
  const fmtSize = fmt.length + fmt.length % 2;
  const size = 12 + 8 + fmtSize + 8 + total + total % 2;
  if (size > 0xffffffff) throw new Error('WAV too large');
  const result = new Uint8Array(size);
  const view = new DataView(result.buffer);
  const encoder = new TextEncoder();
  result.set(encoder.encode('RIFF'), 0);
  view.setUint32(4, size - 8, true);
  result.set(encoder.encode('WAVEfmt '), 8);
  view.setUint32(16, fmt.length, true);
  result.set(fmt, 20);
  const dataOffset = 20 + fmtSize;
  result.set(encoder.encode('data'), dataOffset);
  view.setUint32(dataOffset + 4, total, true);
  let position = dataOffset + 8;
  for (const part of parts) {
    result.set(part, position);
    position += part.length;
  }
  return new Blob([result], { type: 'audio/wav' });
}
