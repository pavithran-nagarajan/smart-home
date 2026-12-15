// expo-file-system is native; this in-memory fake is used by every Jest test.
// Tests can seed or break it through the __ helpers below.
const files = new Map();
const failures = { read: false, write: false };

class Directory {
  constructor(uri) {
    this.uri = uri;
  }
}

class File {
  constructor(...parts) {
    const segments = parts.map((part) => (part instanceof Directory ? part.uri : String(part)));
    this.uri = segments.join('/');
  }

  get exists() {
    return files.has(this.uri);
  }

  create() {
    if (!files.has(this.uri)) files.set(this.uri, '');
  }

  async text() {
    if (failures.read) throw new Error('read failed');
    if (!files.has(this.uri)) throw new Error('file does not exist');
    return files.get(this.uri);
  }

  async write(content) {
    if (failures.write) throw new Error('write failed');
    if (!files.has(this.uri)) throw new Error('file does not exist');
    files.set(this.uri, content);
  }
}

module.exports = {
  File,
  Directory,
  Paths: { document: new Directory('file:///document') },
  __files: files,
  __failures: failures,
  __reset() {
    files.clear();
    failures.read = false;
    failures.write = false;
  },
};
