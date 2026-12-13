// Holds what the traveller says (typed, spoken or tapped) before the guide's data has loaded,
// then answers it, in order, as soon as the data is ready. Shared by the page and the tests.

export function createReadyGate() {
  let ready = false;
  const queue = [];
  return {
    get ready() { return ready; },
    get waiting() { return queue.length; },
    /** Ready: run it now. Not ready: keep it for later (returns false). */
    run(fn, ...args) {
      if (ready) { fn(...args); return true; }
      queue.push([fn, args]);
      return false;
    },
    /** The data is ready: answer everything kept, one after another. */
    async open() {
      ready = true;
      while (queue.length) {
        const [fn, args] = queue.shift();
        try { await fn(...args); } catch { /* one bad turn must not stop the rest */ }
      }
    },
  };
}
