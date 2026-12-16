// Tests that leave a request pending (a fetch mock that never answers) also leave the request's
// timeout timer running, and Jest then reports "a worker process has failed to exit gracefully".
// Timers created during a test must not keep the worker alive, so they are unref'd. They still
// fire when the process is alive, so fake-timer and real-timer tests behave the same.
const realSetTimeout = global.setTimeout;
global.setTimeout = (...args) => {
  const timer = realSetTimeout(...args);
  if (timer && typeof timer.unref === 'function') timer.unref();
  return timer;
};
