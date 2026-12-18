// The API of the static demo: lambda/search.py as the page sees it, over the
// examples of seed/seed.json. No engine, model or mail is behind it: what a
// run or a preview "finds" is made up and says so.
(function () {
  "use strict";

  const { site, serve, ApiError, wallClock, iso, hex } = window.StaticDemo;

  const ENGINES = {
    google_news: "Google News", bing_news: "Bing News", yahoo: "Yahoo", duckduckgo: "DuckDuckGo", brave: "Brave Search",
  };
  const MARKETS = ["ru-RU", "en-US", "en-GB", "de-DE", "fr-FR", "it-IT", "es-ES", "uk-UA", "pl-PL", "nl-NL", "pt-BR", "tr-TR", "ja-JP"];
  const PERIODS = ["any", "day", "week", "month"];
  const LANGUAGES = ["ru", "en", "fr", "it"];
  const EVERY_HOURS = [1, 2, 3, 4, 6, 8, 12];
  const MAX_SEARCHES = 10;
  const RUNS_SHOWN = 20;
  const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;

  // Those the page has no text of its own for, and the English of the rest.
  const ERRORS = {
    not_found: "Not found",
    search_not_found: "Search not found",
    bad_query: "Query: one line of text, up to 300 characters",
    bad_name: "Name: up to 100 characters of text",
    bad_engines: "Choose at least one search engine",
    bad_max_results: "Results per engine: a number from 3 to 30",
    bad_schedule: "Schedule: every 1, 2, 3, 4, 6, 8 or 12 hours, or chosen weekdays at an hour from 0 to 23",
    bad_timezone: "Unknown time zone",
    bad_recipient: "The digest address must be an email address",
    bad_instructions: "Wishes for the digest: up to 1000 characters of text",
    too_many_searches: "Too many searches; delete one first",
    nothing_to_change: "Nothing to change",
    mail_disabled: "This installation sends no mail",
    demo_readonly: "Not available in the demo",
  };
  const fail = (status, code) => { throw new ApiError(status, code, ERRORS[code]); };

  const DEFAULTS = {
    name: "", engines: ["google_news", "bing_news", "yahoo"], market: "en-US", period: "any", max_results: 10,
    schedule: { type: "days", days: [0, 1, 2, 3, 4, 5, 6], hour: 8 }, timezone: "Europe/Berlin", language: "en",
    only_new: true, skip_empty: true, ai: false, ai_instructions: "", active: true,
  };

  // Schedule -------------------------------------------------------------------

  // The first time of the schedule after a moment: on the hours of the day
  // that `every` divides, or at `hour` on the weekdays chosen, in the zone.
  // Zones are off UTC by whole quarters of an hour.
  function nextRun(schedule, zone, after) {
    const quarter = 15 * 60 * 1000;
    let moment = (Math.floor(after.getTime() / quarter) + 1) * quarter;
    for (let step = 0; step < 9 * 96; step += 1, moment += quarter) {
      const clock = wallClock(moment, zone);
      if (clock.minute !== 0) continue;
      if (schedule.type === "hours" ? clock.hour % schedule.every === 0
        : clock.hour === schedule.hour && schedule.days.includes(clock.weekday)) return iso(moment);
    }
    return null;
  }

  // An active search has a next time, unless the combined digest has it.
  function scheduleAll(data, now) {
    const { digest } = data;
    digest.next_run = digest.combined ? nextRun(digest.schedule, digest.timezone, now) : null;
    data.searches.forEach((search) => scheduleOne(data, search, now));
  }

  function scheduleOne(data, search, now) {
    search.next_run = search.active && !data.digest.combined ? nextRun(search.schedule, search.timezone, now) : null;
  }

  // Runs -------------------------------------------------------------------------

  // Headlines for any query, in the languages of the digests. Each run takes
  // the next few, so that "only new" has something to leave out.
  const FOUND = {
    en: { source: "Example News", snippet: "Made-up result of the demo: here the search engines' own text would stand.",
      titles: ["Example: what changed in “{q}” this week", "Example: “{q}”, a guide for beginners", "Example: five questions about “{q}”",
      "Example: “{q}” compared with the alternatives", "Example: the numbers behind “{q}”", "Example: an interview about “{q}”",
        "Example: “{q}”, what to expect next year", "Example: mistakes to avoid with “{q}”"],
      digest: "Made-up digest of the demo: in a real installation a model of Amazon Bedrock sums up the results here.", },
    ru: { source: "Example News", snippet: "Вымышленный результат демо: здесь был бы текст из поисковика.",
      titles: ["Пример: что изменилось в теме «{q}» за неделю", "Пример: «{q}» для начинающих", "Пример: пять вопросов о «{q}»",
        "Пример: «{q}» и альтернативы", "Пример: «{q}» в цифрах", "Пример: интервью о «{q}»",
        "Пример: «{q}», чего ждать в следующем году", "Пример: «{q}», частые ошибки"],
      digest: "Вымышленная сводка демо: в настоящей установке результаты здесь пересказывает модель Amazon Bedrock.", },
    fr: { source: "Example News", snippet: "Résultat fictif de la démo : ici figurerait le texte du moteur de recherche.",
      titles: ["Exemple : « {q} », les nouveautés de la semaine", "Exemple : « {q} » pour débuter", "Exemple : cinq questions sur « {q} »",
        "Exemple : « {q} » face aux alternatives", "Exemple : « {q} » en chiffres", "Exemple : un entretien sur « {q} »",
        "Exemple : « {q} », à quoi s’attendre l’an prochain", "Exemple : « {q} », les erreurs à éviter"],
      digest: "Résumé fictif de la démo : dans une vraie installation, un modèle d’Amazon Bedrock résume ici les résultats.", },
    it: { source: "Example News", snippet: "Risultato inventato della demo: qui ci sarebbe il testo del motore di ricerca.",
      titles: ["Esempio: “{q}”, le novità della settimana", "Esempio: “{q}” per chi inizia", "Esempio: cinque domande su “{q}”",
        "Esempio: “{q}” e le alternative", "Esempio: “{q}” in cifre", "Esempio: un’intervista su “{q}”",
        "Esempio: “{q}”, cosa aspettarsi l’anno prossimo", "Esempio: “{q}”, gli errori da evitare"],
      digest: "Riassunto inventato della demo: in una vera installazione qui un modello di Amazon Bedrock riassume i risultati.", },
  };

  // What the engines would find now: the results of the last run and three
  // new ones, as many as the search takes.
  function collect(search, now) {
    const words = FOUND[search.market.slice(0, 2)] || FOUND.en;
    const first = search.found_so_far || 0;
    const fresh = [0, 1, 2].map((step) => {
      const number = first + step;
      return {
        title: words.titles[number % words.titles.length].replace("{q}", search.query),
        url: `https://news.example.com/${search.id}/${number + 1}`,
        snippet: words.snippet,
        source: words.source,
        engines: [search.engines[number % search.engines.length]],
        published: iso(now.getTime() - (step * 3 + 1) * 3600 * 1000),
      };
    });
    const before = (search.runs.find((run) => run.results.length) || { results: [] }).results;
    return [...fresh, ...before].slice(0, search.max_results * search.engines.length);
  }

  function run(search, now, trigger) {
    const results = collect(search, now);
    const fresh = search.only_new ? results.filter((result) => !search.seen.includes(result.url)) : results;
    const language = FOUND[search.language];
    const summary = search.ai && fresh.length
      ? [language.digest, ...fresh.slice(0, 3).map((result, index) => `• ${result.title} [${index + 1}]`)].join("\n") : "";
    const status = fresh.length || !search.skip_empty ? "no_mail" : "empty";
    record(search, {
      at: iso(now), trigger, status, found: results.length, new: fresh.length, sent: false, errors: {},
      ai: summary ? "ok" : "", summary, results: fresh,
    });
    search.found_so_far = (search.found_so_far || 0) + 3;
    return fresh.length;
  }

  function record(search, entry) {
    search.runs.unshift(entry);
    search.runs.length = Math.min(search.runs.length, RUNS_SHOWN);
    search.seen.push(...entry.results.map((result) => result.url));
    Object.assign(search, { last_run: entry.at, last_status: entry.status, last_count: entry.new, last_error: "" });
  }

  function runDigest(data, now, trigger) {
    const count = data.searches.filter((search) => search.active)
      .reduce((sum, search) => sum + run(search, now, trigger), 0);
    Object.assign(data.digest, {
      last_run: iso(now), last_status: count || !data.digest.skip_empty ? "no_mail" : "empty", last_count: count, last_error: "",
    });
  }

  // The scheduled runs since the last request, the newest of each only.
  function catchUp(data, now) {
    const due = (item) => item.next_run && new Date(item.next_run) <= now;
    if (due(data.digest)) {
      runDigest(data, new Date(data.digest.next_run), "digest");
      scheduleAll(data, now);
    }
    data.searches.filter(due).forEach((search) => {
      run(search, new Date(search.next_run), "schedule");
      scheduleOne(data, search, now);
    });
  }

  // Examples -----------------------------------------------------------------------

  // The searches of seed.json with their history, the times counted back
  // from now.
  function seed(now) {
    const ago = (minutes) => iso(now.getTime() - minutes * 60 * 1000);
    const data = {
      digest: {
        owner: site.email, combined: false, schedule: DEFAULTS.schedule, timezone: "Europe/Berlin",
        recipient: site.email, language: "en", skip_empty: true,
      },
      searches: site.seed.searches.map(({ runs, created_minutes_ago: age, ...entry }) => {
        const search = {
          ...DEFAULTS, recipient: site.email, ...entry, owner: site.email,
          created_at: ago(age), updated_at: ago(age), runs: [], seen: [],
        };
        runs.slice().sort((a, b) => b.minutes_ago - a.minutes_ago).forEach((item) => {
          const results = (item.results || []).map(({ published_hours_ago: hours, ...result }) => ({
            ...result, published: ago(item.minutes_ago + (hours || 0) * 60),
          }));
          record(search, {
            at: ago(item.minutes_ago), trigger: item.trigger, status: item.status || (results.length ? "no_mail" : "empty"),
            found: item.found, new: results.length, sent: false, errors: item.errors || {},
            ai: item.summary ? "ok" : "", summary: item.summary || "", results,
          });
        });
        return search;
      }),
    };
    scheduleAll(data, now);
    return data;
  }

  // Checks ----------------------------------------------------------------------------

  function cleanSchedule(value) {
    if (value && value.type === "hours" && EVERY_HOURS.includes(value.every)) return { type: "hours", every: value.every };
    if (value && value.type === "days" && Array.isArray(value.days) && value.days.length
      && Number.isInteger(value.hour) && value.hour >= 0 && value.hour <= 23) {
      return { type: "days", days: [...new Set(value.days)].sort(), hour: value.hour };
    }
    return fail(400, "bad_schedule");
  }

  function cleanZone(value) {
    try {
      wallClock(0, value || "-");
      return value;
    } catch (error) {
      return fail(400, "bad_timezone");
    }
  }

  function cleanRecipient(value) {
    const address = String(value || "").trim().toLowerCase();
    if (address && !EMAIL.test(address)) fail(400, "bad_recipient");
    return address || site.email;
  }

  // The fields the page sent, checked; those of a search and of the digest.
  function clean(body, allowed) {
    const text = (limit, code) => (value) => (typeof value === "string" && value.length <= limit && !(limit < 1000 && value.includes("\n"))
      ? value.trim() : fail(400, code));
    const checks = {
      query: (value) => text(300, "bad_query")(value) || fail(400, "bad_query"),
      name: text(100, "bad_name"),
      ai_instructions: text(1000, "bad_instructions"),
      engines: (value) => (Array.isArray(value) && value.length ? Object.keys(ENGINES).filter((id) => value.includes(id)) : fail(400, "bad_engines")),
      max_results: (value) => (Number.isInteger(value) && value >= 3 && value <= 30 ? value : fail(400, "bad_max_results")),
      schedule: cleanSchedule,
      timezone: cleanZone,
      recipient: cleanRecipient,
    };
    const fields = {};
    allowed.filter((key) => key in body).forEach((key) => { fields[key] = checks[key] ? checks[key](body[key]) : body[key]; });
    if (!Object.keys(fields).length) fail(400, "nothing_to_change");
    return fields;
  }

  const DIGEST_FIELDS = ["combined", "skip_empty", "schedule", "timezone", "recipient", "language"];
  const SEARCH_FIELDS = [...Object.keys(DEFAULTS), "query", "recipient"];

  // Routes ------------------------------------------------------------------------------

  function publicSearch(search, data) {
    const { runs, seen, found_so_far: found, ...shown } = search;
    return { ...shown, prepared_at: null, in_digest: data.digest.combined };
  }

  // Nothing is sent, so no address waits for verification.
  function list(data) {
    return { items: data.searches.map((search) => publicSearch(search, data)), digest: data.digest, destinations: {}, production: true };
  }

  function admin({ method, parts, query }, data) {
    if (method !== "GET") fail(403, "demo_readonly");
    if (parts[1] === "searches") {
      const owner = query.get("owner");
      const all = list(data);
      if (owner && owner !== site.email) return { ...all, items: [], digest: null };
      return owner ? all : { ...all, digest: undefined };
    }
    if (parts[1] === "proxy") {
      return {
        enabled: false, direct_first: true, engines: ["duckduckgo", "brave"],
        proxies: [
          { id: "demo0001", url: "socks5h://reader:****@proxy.example.net:1080", has_password: true },
          { id: "demo0002", url: "http://proxy.example.org:3128", has_password: false },
        ],
      };
    }
    if (parts[1] === "users") {
      const user = { status: "CONFIRMED", enabled: true, created: iso(new Date()), admin: false, mfa: false, searches: 0, self: false };
      return { items: [
        { ...user, email: "anna@example.com", mfa: true },
        { ...user, email: site.email, admin: true, searches: data.searches.length, self: true },
        { ...user, email: "new.user@example.com", status: "FORCE_CHANGE_PASSWORD" },
        { ...user, email: "peter@example.com", enabled: false },
      ] };
    }
    return fail(404, "not_found");
  }

  function handle(request, data) {
    const { method, parts, body } = request;
    const route = `${method} ${parts.length > 1 && parts[0] === "searches" ? ["searches", "*", ...parts.slice(2)].join("/") : parts.join("/")}`;
    const now = new Date();
    catchUp(data, now);
    if (parts[0] === "admin") return admin(request, data);

    switch (route) {
      case "GET me":
        return {
          email: site.email, admin: true, engines: Object.entries(ENGINES).map(([id, label]) => ({ id, label })),
          default_engines: DEFAULTS.engines, proxied: [], markets: MARKETS, periods: PERIODS, languages: LANGUAGES,
          every_hours: EVERY_HOURS, max_searches: MAX_SEARCHES, tick_minutes: 5, lead_minutes: 180, sender: "", mail: false, demo: true,
          ai: { enabled: true, model: "eu.amazon.nova-2-lite-v1:0", spent: 0.01, limit: 0.2 },
        };
      case "GET version":
        return {
          version: site.version, repository: site.repository, url: `https://github.com/${site.repository}/releases`,
          latest: site.version, newer: [], checked_at: iso(now), error: null,
        };
      case "GET digest":
        return data.digest;
      case "PUT digest": {
        Object.assign(data.digest, clean(body, DIGEST_FIELDS), { updated_at: iso(now) });
        scheduleAll(data, now);
        return data.digest;
      }
      case "POST digest/run":
        runDigest(data, now, "digest");
        return [202, { started: site.email }];
      case "GET searches":
        return list(data);
      case "POST searches": {
        if (data.searches.length >= MAX_SEARCHES) fail(409, "too_many_searches");
        const search = {
          ...DEFAULTS, recipient: site.email, ...clean({ query: "", ...body }, SEARCH_FIELDS), id: hex(6), owner: site.email,
          created_at: iso(now), updated_at: iso(now), runs: [], seen: [],
        };
        scheduleOne(data, search, now);
        data.searches.push(search);
        return [201, publicSearch(search, data)];
      }
      case "POST destinations":
        return fail(400, "mail_disabled");
      default:
    }

    const search = parts[0] === "searches" && data.searches.find((item) => item.id === parts[1]);
    if (!search) fail(404, parts[0] === "searches" ? "search_not_found" : "not_found");
    switch (route) {
      case "GET searches/*":
        return publicSearch(search, data);
      case "PATCH searches/*":
        Object.assign(search, clean(body, SEARCH_FIELDS), { updated_at: iso(now) });
        scheduleOne(data, search, now);
        return publicSearch(search, data);
      case "DELETE searches/*":
        data.searches.splice(data.searches.indexOf(search), 1);
        return { deleted: search.id };
      case "POST searches/*/run":
        run(search, now, "manual");
        return [202, { started: search.id }];
      case "POST searches/*/preview":
        return { results: collect(search, now).map((result) => ({ ...result, seen: search.seen.includes(result.url) })), errors: {} };
      case "GET searches/*/runs":
        return { items: search.runs };
      case "DELETE searches/*/seen":
        search.seen = [];
        return { forgotten: search.id };
      default:
        return fail(404, "not_found");
    }
  }

  serve({ seed, handle });
})();
