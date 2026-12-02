import { STORAGE_KEYS } from "../app_constants";

// in-memory state (this tab's current state) versions. Currently just
// timestamps of the last time the state was saved to browser storage.
const LOCAL_STATE_VERSIONS = {
  [STORAGE_KEYS.VERSION_DATA_STATE]: -1,
  [STORAGE_KEYS.VERSION_FILES]: -1,
};

type BrowserStateTypes = keyof typeof LOCAL_STATE_VERSIONS;

const readBrowserStateVersion = (type: BrowserStateTypes): number | null => {
  try {
    const raw = localStorage.getItem(type);
    if (raw == null) {
      return null;
    }
    const storageTimestamp = JSON.parse(raw);
    if (
      typeof storageTimestamp !== "number" ||
      !Number.isFinite(storageTimestamp)
    ) {
      return null;
    }
    return storageTimestamp;
  } catch {
    return null;
  }
};

export const isBrowserStorageStateNewer = (type: BrowserStateTypes) => {
  const storageTimestamp = readBrowserStateVersion(type);
  if (storageTimestamp === null) {
    return false;
  }
  return storageTimestamp > LOCAL_STATE_VERSIONS[type];
};

export const updateBrowserStateVersion = (type: BrowserStateTypes) => {
  const storageTimestamp = readBrowserStateVersion(type);
  const timestamp = Math.max(
    Date.now(),
    LOCAL_STATE_VERSIONS[type] + 1,
    storageTimestamp !== null ? storageTimestamp + 1 : -Infinity,
  );
  try {
    localStorage.setItem(type, JSON.stringify(timestamp));
    LOCAL_STATE_VERSIONS[type] = timestamp;
  } catch (error) {
    console.error("error while updating browser state verison", error);
  }
};

export const resetBrowserStateVersions = () => {
  for (const key of Object.keys(LOCAL_STATE_VERSIONS) as BrowserStateTypes[]) {
    const timestamp = -1;
    LOCAL_STATE_VERSIONS[key] = timestamp;
    try {
      localStorage.setItem(key, JSON.stringify(timestamp));
    } catch (error) {
      console.error("error while resetting browser state verison", error);
    }
  }
};
