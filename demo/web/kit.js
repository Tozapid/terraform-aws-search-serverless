// The static demo: the page of web/ with no server behind it. This file
// stands in for Cognito and for the API: the visitor is signed in already,
// and every request to /api is answered here, in the browser, by the rules
// of api.js. What a visitor changes stays in the localStorage of their
// browser; "Start over" brings the examples back.
//
// The same file is in demo/web/ of every module. It loads after loading.js,
// whose window.fetch it wraps, and before app.js.
(function () {
  "use strict";

  const site = window.STATIC_DEMO || {};
  const STATE_KEY = `static-demo:${site.name}:state`;
  const ACCOUNT_KEY = `static-demo:${site.name}:account`;
  // The examples count their times back from the first visit; after this
  // long they are made again, so that the demo looks recent.
  const KEEP_MS = 7 * 24 * 3600 * 1000;

  const TEXT = {
    en: { note: "Static demo: no server, your changes stay in this browser.", reset: "Start over" },
    ru: { note: "Статичное демо: сервера нет, изменения остаются в этом браузере.", reset: "Начать заново" },
    fr: { note: "Démo statique : pas de serveur, vos modifications restent dans ce navigateur.", reset: "Recommencer" },
    it: { note: "Demo statica: nessun server, le modifiche restano in questo browser.", reset: "Ricomincia" },
  };

  // Storage ------------------------------------------------------------------

  // A private window may refuse storage: the demo then lasts until reload.
  function read(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch (error) {
      return null;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      // Refused or full; the copy in memory serves.
    }
  }

  function startOver() {
    try {
      localStorage.removeItem(STATE_KEY);
      localStorage.removeItem(ACCOUNT_KEY);
    } catch (error) {
      // Nothing was kept.
    }
    location.reload();
  }

  // API ----------------------------------------------------------------------

  class ApiError extends Error {
    constructor(status, code, message, detail) {
      super(message || code);
      Object.assign(this, { status, code, detail });
    }
  }

  let api = null;
  let state = null;

  function load() {
    if (state) return state;
    const kept = read(STATE_KEY);
    const fresh = kept && kept.version === site.version && Date.now() - kept.since < KEEP_MS;
    state = fresh ? kept : { version: site.version, since: Date.now(), data: api.seed(new Date()) };
    if (!fresh) write(STATE_KEY, state);
    return state;
  }

  // { seed(now) -> data, handle(request, data) -> body or [status, body] }.
  // A request has method, path (without /api), parts, query and body.
  function serve(definition) {
    api = definition;
  }

  async function answer(url, init) {
    const path = url.pathname.replace(/^\/api(?=\/|$)/, "");
    const method = String((init && init.method) || "GET").toUpperCase();
    const reply = (status, body) => new Response(JSON.stringify(body), {
      status, headers: { "Content-Type": "application/json; charset=utf-8" },
    });
    try {
      let body = init && init.body;
      if (typeof body === "string" && body) {
        try {
          body = JSON.parse(body);
        } catch (error) {
          throw new ApiError(400, "bad_json", "Invalid JSON");
        }
      }
      const result = await api.handle({
        method,
        path,
        parts: path.split("/").filter(Boolean).map(decodeURIComponent),
        query: url.searchParams,
        body: body || {},
      }, load().data);
      write(STATE_KEY, state);
      return Array.isArray(result) ? reply(result[0], result[1]) : reply(200, result);
    } catch (error) {
      if (!(error instanceof ApiError)) {
        console.error(error);
        return reply(500, { error: "Internal error", code: "internal" });
      }
      return reply(error.status, { error: error.message, code: error.code, ...(error.detail ? { detail: error.detail } : {}) });
    }
  }

  const original = window.fetch;
  window.fetch = function (input, init) {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.origin === location.origin && /^\/api(\/|$)/.test(url.pathname)) return answer(url, init);
    return original.apply(this, arguments);
  };

  // Sign-in --------------------------------------------------------------------

  // What app.js uses of amazon-cognito-identity-js, for one account: the one
  // published on the sign-in page.
  const account = read(ACCOUNT_KEY) || { signedIn: true, attributes: {} };
  const keepAccount = () => write(ACCOUNT_KEY, account);
  const later = (done, ...args) => setTimeout(() => done(...args), 0);
  const token = { getJwtToken: () => "static-demo", payload: {} };
  const session = {
    isValid: () => true,
    getIdToken: () => token,
    getAccessToken: () => token,
    getRefreshToken: () => ({ getToken: () => "static-demo" }),
  };

  class CognitoUser {
    constructor({ Username }) {
      this.username = Username;
    }
    getUsername() { return this.username; }
    getSession(done) { later(done, account.signedIn ? null : new Error("auth"), account.signedIn ? session : null); }
    getSignInUserSession() { return account.signedIn ? session : null; }
    authenticateUser(details, callbacks) {
      if (String(details.Username).toLowerCase() !== site.email || details.Password !== site.password) {
        later(callbacks.onFailure, Object.assign(new Error("Incorrect username or password."), { code: "NotAuthorizedException" }));
        return;
      }
      account.signedIn = true;
      keepAccount();
      later(callbacks.onSuccess, session);
    }
    signOut(done) {
      account.signedIn = false;
      keepAccount();
      if (done) later(done);
    }
    getUserAttributes(done) {
      later(done, null, Object.entries({ email: site.email, ...account.attributes })
        .map(([Name, Value]) => ({ getName: () => Name, getValue: () => Value })));
    }
    updateAttributes(attributes, done) {
      attributes.forEach(({ Name, Value }) => { account.attributes[Name] = Value; });
      keepAccount();
      later(done, null, "SUCCESS");
    }
    getUserData(done) { later(done, null, { UserMFASettingList: [] }); }
  }

  window.AmazonCognitoIdentity = {
    CognitoUser,
    CognitoUserPool: class {
      getCurrentUser() { return account.signedIn ? new CognitoUser({ Username: site.email }) : null; }
    },
    AuthenticationDetails: class {
      constructor(details) { Object.assign(this, details); }
    },
  };

  // The note --------------------------------------------------------------------

  const note = document.createElement("aside");
  note.className = "static-demo";
  const text = document.createElement("span");
  const button = document.createElement("button");
  button.type = "button";
  button.addEventListener("click", startOver);
  note.append(text, button);
  function draw() {
    const words = TEXT[(document.documentElement.lang || "").slice(0, 2)] || TEXT.en;
    text.textContent = words.note;
    button.textContent = words.reset;
  }
  draw();
  new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  document.body.append(note);

  // Time zones -------------------------------------------------------------------

  const formats = {};

  // The wall clock of a zone at a moment; weekday 0 is Monday.
  function wallClock(moment, zone) {
    formats[zone] = formats[zone] || new Intl.DateTimeFormat("en-US", {
      timeZone: zone, hourCycle: "h23", weekday: "short",
      year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
    });
    const parts = Object.fromEntries(formats[zone].formatToParts(moment).map((part) => [part.type, part.value]));
    return {
      year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
      hour: Number(parts.hour), minute: Number(parts.minute),
      weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday),
    };
  }

  // Times as the Lambda writes them: UTC to the second.
  const iso = (moment) => new Date(moment).toISOString().replace(/\.\d+Z$/, "Z");

  // The id of a new item: hex digits, as secrets.token_hex(bytes).
  const hex = (bytes) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("");

  window.StaticDemo = { site, serve, ApiError, wallClock, iso, hex };
})();
