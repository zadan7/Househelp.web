const fallback = new Map();

const getStore = () => {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : fallback;
  } catch (error) {
    return fallback;
  }
};

const getItem = async (key) => {
  const store = getStore();
  return store instanceof Map ? store.get(String(key)) ?? null : store.getItem(String(key));
};

const setItem = async (key, value) => {
  const store = getStore();
  if (store instanceof Map) store.set(String(key), String(value));
  else store.setItem(String(key), String(value));
};

const removeItem = async (key) => {
  const store = getStore();
  if (store instanceof Map) store.delete(String(key));
  else store.removeItem(String(key));
};

const getAllKeys = async () => {
  const store = getStore();
  if (store instanceof Map) return [...store.keys()];
  return Array.from({ length: store.length }, (_, index) => store.key(index)).filter(Boolean);
};

const multiGet = async (keys) => Promise.all(keys.map(async (key) => [key, await getItem(key)]));
const multiSet = async (pairs) => Promise.all(pairs.map(([key, value]) => setItem(key, value))).then(() => undefined);
const multiRemove = async (keys) => Promise.all(keys.map(removeItem)).then(() => undefined);

const clear = async () => {
  const store = getStore();
  store.clear();
};

export default { getItem, setItem, removeItem, getAllKeys, multiGet, multiSet, multiRemove, clear };