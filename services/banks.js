// Bank code -> bank name, using the backend list (so the Flutterwave secret never ships in the app).
let cache = null;
export const getBankName = async (code) => {
  if (!code) return '';
  try {
    if (!cache) {
      const res = await fetch('https://househelp-app-h28t.vercel.app/banks');
      const json = await res.json();
      if (json.status === 'success' && Array.isArray(json.data)) {
        cache = Object.fromEntries(json.data.map((b) => [String(b.code), b.name]));
      }
    }
    return cache?.[String(code)] || '';
  } catch (e) {
    return '';
  }
};
