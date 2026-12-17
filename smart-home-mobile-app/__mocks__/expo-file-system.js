// expo-file-system is native; this in-memory fake is used by every Jest test.
// Tests can seed or break it through the __ helpers below.
const files = new Map();
const failures = { read: false, write: false, move: false };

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

  async move(destination, options = {}) {
    if (failures.move) throw new Error('move failed');
    if (!files.has(this.uri)) throw new Error('file does not exist');
    if (files.has(destination.uri) && !options.overwrite) throw new Error('destination exists');
    files.set(destination.uri, files.get(this.uri));
    files.delete(this.uri);
    this.uri = destination.uri;
  }

  delete() {
    files.delete(this.uri);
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
    failures.move = false;
  },
};
