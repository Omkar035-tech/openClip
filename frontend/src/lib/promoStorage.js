const DB_NAME = "openclip_studio_db"
const DB_VERSION = 1
const STORE_NAME = "settings"
const PROMO_KEY = "promo_config"

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("IndexedDB not available"))
      return
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"))
  })
}

export async function loadPromoConfigFromIDB(defaults) {
  try {
    const db = await openDb()
    const saved = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly")
      const store = tx.objectStore(STORE_NAME)
      const getReq = store.get(PROMO_KEY)
      getReq.onsuccess = () => resolve(getReq.result ?? null)
      getReq.onerror = () => reject(getReq.error)
    })
    db.close()

    if (saved && typeof saved === "object") {
      return {
        ...defaults,
        ...saved,
        items: Array.isArray(saved.items) && saved.items.length > 0 ? saved.items : defaults.items
      }
    }
  } catch (e) {
    console.warn("IndexedDB load failed, checking localStorage fallback:", e)
  }

  try {
    const raw = localStorage.getItem("openclip_promo_config")
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === "object") {
        return {
          ...defaults,
          ...parsed,
          items: Array.isArray(parsed.items) && parsed.items.length > 0 ? parsed.items : defaults.items
        }
      }
    }
  } catch { /* ignore */ }

  return defaults
}

export async function savePromoConfigToIDB(config) {
  if (!config || typeof config !== "object") return
  try {
    localStorage.setItem("openclip_promo_config", JSON.stringify(config))
  } catch { /* ignore */ }

  try {
    const db = await openDb()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite")
      const store = tx.objectStore(STORE_NAME)
      const putReq = store.put(config, PROMO_KEY)
      putReq.onsuccess = () => resolve()
      putReq.onerror = () => reject(putReq.error)
    })
    db.close()
  } catch (e) {
    console.warn("IndexedDB save failed:", e)
  }
}
