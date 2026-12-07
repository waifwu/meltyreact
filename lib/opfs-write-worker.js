// Helper for browsers whose main thread has no FileSystemFileHandle.createWritable()
// (Safari before 26): the page sends { id, path, name, bytes }, the file's folders under
// the origin's OPFS root and its name, and this worker opens it there and writes the whole
// file through a synchronous access handle. { id, handle, bytes } (a cloned handle) is the
// fallback when the page could not tell where the file is (lib/opfs.js helperWrite).
self.onmessage = async (ev) => {
  const { id, path, name, handle, bytes } = ev.data;
  let ah = null;
  try {
    let file = handle;
    if (path) {
      let dir = await navigator.storage.getDirectory();
      for (const part of path) dir = await dir.getDirectoryHandle(part, { create: true });
      file = await dir.getFileHandle(name, { create: true });
    }
    ah = await file.createSyncAccessHandle();
    ah.truncate(0);
    const n = ah.write(bytes, { at: 0 });
    if (n !== bytes.byteLength) throw new Error(`short write: ${n} of ${bytes.byteLength}`);
    ah.flush();
    self.postMessage({ id });
  } catch (e) {
    self.postMessage({ id, error: { name: e && e.name || 'Error', message: e && e.message || String(e) } });
  } finally {
    if (ah) try { ah.close(); } catch {}
  }
};
