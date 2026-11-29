const EDGE_FUNCTION_URL = "https://ihtbokgftahlnwpsgmyy.supabase.co/functions/v1/emskk-api";
const SUPABASE_ANON_KEY = "sb_publishable_SNeGnTkt6wBTexgH4faIXQ_PvEloSQZ";

const LOGIN_KEY = "ems_admin_login";
const ADMIN_GATE_KEY = "emskk_admin_gate";
const CACHE_KEY_EMS = "ems_cache_v1";

const CACHE_TTL = 1000 * 60 * 5;

function isCacheValid(time){
  return (Date.now() - time) < CACHE_TTL;
}

function safeHref(raw){
  if (!raw) return null;
  try {
    const url = new URL(raw, window.location.href);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.href;
  } catch (e) {
    return null;
  }
}

async function callApi(action, payload = {}) {
  let token = payload.token;
  if (!token) {
    try {
      const session = JSON.parse(localStorage.getItem(LOGIN_KEY));
      if (session && session.token) token = session.token;
    } catch (e) {
    }
  }

  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": "Bearer " + SUPABASE_ANON_KEY
    },
    body: JSON.stringify({ action, ...payload, token })
  });
  const result = await res.json();

  if (
    result && result.success === false && typeof result.message === "string" &&
    (result.message.startsWith("Unauthorized") || result.message.startsWith("Forbidden"))
  ) {
    throw new Error(result.message);
  }

  return result;
}

(function () {
  let gateBusy = false;

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    if (e.isComposing || e.repeat) return;
    if (!e.target || e.target.id !== "adminPassword") return;
    if (typeof checkLogin !== "function") return;

    e.preventDefault();
    if (gateBusy) return;
    if (!e.target.value.trim()) return;

    gateBusy = true;
    Promise.resolve()
      .then(function () { return checkLogin(); })
      .catch(function (err) { console.error(err); })
      .then(function () { gateBusy = false; });
  });
})();
