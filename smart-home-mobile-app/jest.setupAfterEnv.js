/* global beforeAll, afterAll */
// jest.setup.js unrefs every timer so a pending request cannot keep a worker alive. In a single-file
// (in-band) run nothing else keeps the process alive, so Node can exit while a test still awaits
// a timer and Jest prints nothing and exits 0. One ref'd interval, alive only for the run of this
// file, keeps the event loop busy; it is cleared after the last test so the worker still exits.
const realSetInterval = global.setInterval;
const realClearInterval = global.clearInterval;
let keepAlive;
beforeAll(() => {
  keepAlive = realSetInterval(() => undefined, 1_000);
});
afterAll(() => {
  realClearInterval(keepAlive);
});
