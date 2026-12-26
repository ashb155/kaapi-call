// Just enough of a phone's storage for the tests: one store with an index on meId. Like the real one it
// copies what it is given, answers later, and does all of a transaction or none of it.
type Row = { id: string; meId: string };

export const phone = {
  rows: new Map<string, Row>(),
  works: "yes" as "yes" | "full" | "off" | "never answers",
  writes: 0,
  most: 0, // rows there have been at once
};

const later = (fn: () => void) => setImmediate(fn);

Object.assign(globalThis, {
  indexedDB: {
    open() {
      const asked: Record<string, any> = {};
      if (phone.works === "off") throw new DOMException("Not in a private window", "InvalidStateError");
      if (phone.works === "never answers") return asked;
      asked.result = {
        createObjectStore: () => ({ createIndex() {} }),
        close() {},
        transaction() {
          const next = new Map(phone.rows);
          const all: Record<string, any> = {
            objectStore: () => ({
              put: (row: Row) => next.set(row.id, structuredClone(row)),
              delete: (id: string) => next.delete(id),
              index: () => ({ getAll: (meId: string) => ({ result: structuredClone([...phone.rows.values()].filter((r) => r.meId === meId)) }) }),
            }),
          };
          later(() => {
            if (phone.works === "full" && next.size > phone.rows.size) {
              all.error = new DOMException("Full", "QuotaExceededError");
              return all.onabort();
            }
            phone.rows = next;
            phone.writes++;
            phone.most = Math.max(phone.most, next.size);
            all.oncomplete();
          });
          return all;
        },
      };
      later(() => {
        asked.onupgradeneeded?.();
        asked.onsuccess();
      });
      return asked;
    },
  },
});
