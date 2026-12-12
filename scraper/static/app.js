const state = {
  snapshot: null,
  activeTab: "overview",
  theatresPage: 1,
  moviesPage: 1,
  showtimesPage: 1,
  definitionsLoaded: false,
};

const $ = (id) => document.getElementById(id);

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function platformBadge(plat) {
  const cls =
    plat === "both" ? "badge-both" :
    plat === "bms_only" ? "badge-bms" :
    plat === "district_only" ? "badge-district" : "";
  return `<span class="badge ${cls}">${esc(plat || "unknown")}</span>`;
}

function statusBadge(st) {
  const cls =
    st === "available" ? "badge-both" :
    st === "filling_fast" ? "badge-warn" :
    st === "almost_full" || st === "sold_out" ? "badge-danger" : "";
  return `<span class="badge ${cls}">${esc(st || "unknown")}</span>`;
}

async function apiGet(path, params = {}) {
  const url = new URL(path, window.location.origin);
  if (state.snapshot) url.searchParams.set("snapshot", state.snapshot);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
  }
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

function buildExportUrl(path, params = {}) {
  const url = new URL(path, window.location.origin);
  if (state.snapshot) url.searchParams.set("snapshot", state.snapshot);
  url.searchParams.set("export", "csv");
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
  }
  return url.toString();
}

function populateSelect(el, items, allLabel, selectedVal) {
  const prev = selectedVal !== undefined ? selectedVal : el.value;
  el.innerHTML = `<option value="">${esc(allLabel)}</option>`;
  for (const item of items) {
    const val = typeof item === "object" ? item.id : item;
    const label = typeof item === "object" ? item.name : item;
    const opt = document.createElement("option");
    opt.value = val;
    opt.textContent = label;
    if (val === prev) opt.selected = true;
    el.appendChild(opt);
  }
}

function renderBars(container, rows, suffix = "") {
  if (!rows || !rows.length) {
    container.innerHTML = `<p class="muted">No data in this snapshot.</p>`;
    return;
  }
  const maxVal = Math.max(...rows.map((r) => r.count ?? r.pct ?? 0), 1);
  container.innerHTML = rows
    .map((r) => {
      const val = r.count ?? r.pct ?? 0;
      const width = Math.round((val / maxVal) * 100);
      const display = r.pct !== undefined ? `${r.pct}% (${r.populated}/${r.total})` : `${val}${suffix}`;
      return `
        <div class="bar-row">
          <div class="bar-label" title="${esc(r.label)}">${esc(r.label)}</div>
          <div class="bar-track"><div class="bar-fill" style="width:${width}%"></div></div>
          <div class="bar-val">${esc(display)}</div>
        </div>
      `;
    })
    .join("");
}

function renderPagination(container, data, onPage) {
  const totalPages = Math.max(1, Math.ceil(data.total / data.page_size));
  container.innerHTML = `
    <span class="muted">Showing page ${data.page} of ${totalPages} (${data.total} total)</span>
    <div style="display:flex;gap:8px;">
      <button class="btn btn-secondary btn-sm" ${data.page <= 1 ? "disabled" : ""} id="${container.id}-prev">Prev</button>
      <button class="btn btn-secondary btn-sm" ${data.page >= totalPages ? "disabled" : ""} id="${container.id}-next">Next</button>
    </div>
  `;
  const prevBtn = $(`${container.id}-prev`);
  const nextBtn = $(`${container.id}-next`);
  if (prevBtn) prevBtn.onclick = () => onPage(data.page - 1);
  if (nextBtn) nextBtn.onclick = () => onPage(data.page + 1);
}

function openDrawer(title, html) {
  $("drawer-title").textContent = title;
  $("drawer-body").innerHTML = html;
  $("drawer-backdrop").style.display = "block";
  $("detail-drawer").classList.add("open");
}
function closeDrawer() {
  $("drawer-backdrop").style.display = "none";
  $("detail-drawer").classList.remove("open");
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabName}`));
  if (tabName === "overview") loadOverview();
  if (tabName === "cities") loadCities();
  if (tabName === "theatres") loadTheatres();
  if (tabName === "movies") loadMovies();
  if (tabName === "showtimes") loadShowtimes();
  if (tabName === "definitions") loadDefinitions();
}

async function loadSnapshots() {
  const data = await apiGet("/api/snapshots");
  const sel = $("snapshot-select");
  sel.innerHTML = "";
  for (const s of data.snapshots) {
    const opt = document.createElement("option");
    opt.value = s.filename;
    opt.textContent = `${s.label} (${s.size_kb} KB)`;
    sel.appendChild(opt);
  }
  state.snapshot = data.default;
  if (state.snapshot) sel.value = state.snapshot;
}

async function loadOverview() {
  const data = await apiGet("/api/overview");
  const k = data.kpis;
  const ts = k.last_scraped_at ? new Date(k.last_scraped_at).toLocaleString() : "—";
  $("overview-kpis").innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Districts</div><div class="kpi-value">${k.districts_count}</div></div>
    <div class="kpi-card"><div class="kpi-label">Cities / Towns</div><div class="kpi-value">${k.cities_count}</div></div>
    <div class="kpi-card"><div class="kpi-label">Theatres</div><div class="kpi-value">${k.theatres_count}</div></div>
    <div class="kpi-card"><div class="kpi-label">Movies</div><div class="kpi-value">${k.movies_count}</div></div>
    <div class="kpi-card"><div class="kpi-label">Showtimes</div><div class="kpi-value">${k.showtimes_count}</div></div>
    <div class="kpi-card"><div class="kpi-label">Last Scraped</div><div class="kpi-sub">${esc(ts)}</div></div>
  `;
  renderBars($("chart-platform"), data.theatres_by_platform);
  renderBars($("chart-formats"), data.top_formats);
  renderBars($("chart-district"), data.theatres_by_district);
  renderBars($("chart-coverage"), data.coverage);
}

async function loadCities() {
  const data = await apiGet("/api/cities");
  const grouped = {};
  for (const c of data.items) {
    const d = c.district || "Other";
    grouped[d] = grouped[d] || [];
    grouped[d].push(c);
  }
  const distEntries = Object.entries(grouped).sort((a, b) => {
    const totA = (data.district_totals && data.district_totals[a[0]]) ?? a[1].reduce((acc, x) => acc + (x.unique_theatre_count ?? 0), 0);
    const totB = (data.district_totals && data.district_totals[b[0]]) ?? b[1].reduce((acc, x) => acc + (x.unique_theatre_count ?? 0), 0);
    return totB - totA || a[0].localeCompare(b[0]);
  });

  $("cities-grouped").innerHTML = distEntries
    .map(([dist, list]) => {
      const sortedList = [...list].sort((a, b) => (b.unique_theatre_count ?? 0) - (a.unique_theatre_count ?? 0));
      const totalT = (data.district_totals && data.district_totals[dist]) ?? sortedList.reduce((acc, x) => acc + (x.unique_theatre_count ?? 0), 0);
      const activeSubCities = sortedList.filter((c) => (c.unique_theatre_count ?? 0) > 0);
      const rows = activeSubCities
        .map(
          (c) => `
          <div class="city-row">
            <div>
              <strong>${esc(c.city_name)}</strong>
              <span class="mono muted">(${esc(c.city_slug)})</span>
              <div class="muted">${c.unique_theatre_count} theatres${c.movie_count ? ` · ${c.movie_count} movies` : ""}</div>
            </div>
            <div class="city-links">
              <button class="link-btn" onclick="jumpToTheatres({city:'${esc(c.city_slug)}'})">Theatres</button>
              <button class="link-btn" onclick="jumpToShowtimes({city:'${esc(c.city_slug)}'})">Showtimes</button>
            </div>
          </div>`
        )
        .join("");
      return `
        <div class="card district-card">
          <h3>
            <span>${esc(dist)} <span class="muted">(${totalT} theatres)</span></span>
            <span class="city-links">
              <button class="link-btn" onclick="jumpToTheatres({district:'${esc(dist)}'})">All Theatres</button>
              <button class="link-btn" onclick="jumpToShowtimes({district:'${esc(dist)}'})">Showtimes</button>
            </span>
          </h3>
          ${rows || `<p class="muted">No active theatres.</p>`}
        </div>`;
    })
    .join("");
}

window.jumpToTheatres = (opts) => {
  if (typeof opts === "string") opts = { city: opts };
  if (opts.district) $("t-district").dataset.pending = opts.district;
  else $("t-district").value = "";
  if (opts.city) $("t-city").dataset.pending = opts.city;
  else $("t-city").value = "";
  state.theatresPage = 1;
  switchTab("theatres");
};
window.jumpToShowtimes = (opts) => {
  if (opts.district) $("s-district").dataset.pending = opts.district;
  else $("s-district").value = "";
  if (opts.city) $("s-city").dataset.pending = opts.city;
  else $("s-city").value = "";
  if (opts.theatre_id) $("s-theatre").dataset.pending = opts.theatre_id;
  if (opts.movie_id) $("s-movie").dataset.pending = opts.movie_id;
  state.showtimesPage = 1;
  closeDrawer();
  switchTab("showtimes");
};

function getTheatreFilters() {
  return {
    q: $("t-q").value.trim(),
    district: $("t-district").dataset.pending || $("t-district").value,
    city: $("t-city").dataset.pending || $("t-city").value,
    chain: $("t-chain").value,
    platform: $("t-platform").value,
    format: $("t-format").value,
  };
}

async function loadTheatres() {
  const filters = getTheatreFilters();
  const data = await apiGet("/api/theatres", { ...filters, page: state.theatresPage, page_size: 50 });
  populateSelect($("t-district"), data.facets.districts, "All Districts", filters.district);
  delete $("t-district").dataset.pending;
  populateSelect($("t-city"), data.facets.cities, "All Cities", filters.city);
  delete $("t-city").dataset.pending;
  populateSelect($("t-chain"), data.facets.chains, "All Chains");
  populateSelect($("t-platform"), data.facets.platforms, "All Platforms");
  populateSelect($("t-format"), data.facets.formats, "All Formats");

  $("theatres-count-label").textContent = `${data.total} matching theatres`;
  const tbody = $("theatres-tbody");
  tbody.innerHTML = data.items
    .map(
      (t, idx) => `
      <tr class="clickable" data-idx="${idx}">
        <td><strong>${esc(t.name)}</strong><div class="muted">${esc(t.address || "")}</div></td>
        <td>${esc(t.chain)}</td>
        <td>${esc(t.city_name)}<div class="muted">${esc(t.district)}</div></td>
        <td class="mono">${esc(t.pincode || "—")}</td>
        <td>${t.supported_formats.slice(0, 4).map((f) => `<span class="badge">${esc(f)}</span>`).join("")}</td>
        <td>${platformBadge(t.platform_availability)}</td>
      </tr>`
    )
    .join("");

  tbody.querySelectorAll("tr").forEach((tr) => {
    tr.onclick = () => {
      const t = data.items[Number(tr.dataset.idx)];
      openDrawer(
        t.name,
        `
        <div class="kv-row"><span class="kv-label">Theatre ID</span><span class="kv-val mono">${esc(t.theatre_id)}</span></div>
        <div class="kv-row"><span class="kv-label">Chain</span><span class="kv-val">${esc(t.chain)}</span></div>
        <div class="kv-row"><span class="kv-label">Primary City / District</span><span class="kv-val">${esc(t.city_name)} (${esc(t.district)})</span></div>
        <div class="kv-row"><span class="kv-label">Listed In Cities</span><span class="kv-val">${(t.listed_in_cities || []).map((c) => `<span class="badge">${esc(c)}</span>`).join("") || "—"}</span></div>
        <div class="kv-row"><span class="kv-label">Address</span><span class="kv-val">${esc(t.address || "—")}</span></div>
        <div class="kv-row"><span class="kv-label">Coordinates</span><span class="kv-val mono">${t.latitude ?? "—"}, ${t.longitude ?? "—"}</span></div>
        <div class="kv-row"><span class="kv-label">Day Stats</span><span class="kv-val">Screens: ${t.screen_count ?? "—"} · Shows: ${t.shows_count ?? 0} · Cancellable: ${t.cancellable === null ? "—" : t.cancellable ? "Yes" : "No"} · Food: ${t.food_available === null ? "—" : t.food_available ? "Yes" : "No"}</span></div>
        <div class="kv-row"><span class="kv-label">Supported Formats</span><span class="kv-val">${t.supported_formats.map((f) => `<span class="badge">${esc(f)}</span>`).join("") || "—"}</span></div>
        <div class="kv-row"><span class="kv-label">Amenities</span><span class="kv-val">${t.amenities.map((a) => `<span class="badge">${esc(a)}</span>`).join("") || "—"}</span></div>
        <div class="kv-row"><span class="kv-label">Ticketing Platforms</span><span class="kv-val">${platformBadge(t.platform_availability)} ${t.ticketing_platforms.join(", ")}</span></div>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <button class="btn btn-primary btn-sm" onclick="jumpToShowtimes({theatre_id:'${esc(t.theatre_id)}'})">View Showtimes at Theatre</button>
          <a class="btn btn-secondary btn-sm" href="${esc(t.source_url)}" target="_blank" rel="noopener">Open on seats.movie</a>
        </div>`
      );
    };
  });

  renderPagination($("theatres-pagination"), data, (p) => {
    state.theatresPage = p;
    loadTheatres();
  });
}

function getMovieFilters() {
  return {
    q: $("m-q").value.trim(),
    language: $("m-language").value,
    genre: $("m-genre").value,
    cbfc: $("m-cbfc").value,
    format: $("m-format").value,
    district: $("m-district").value,
    city: $("m-city").value,
  };
}

async function loadMovies() {
  const filters = getMovieFilters();
  const data = await apiGet("/api/movies", { ...filters, page: state.moviesPage, page_size: 50 });
  populateSelect($("m-language"), data.facets.languages, "All Languages");
  populateSelect($("m-genre"), data.facets.genres, "All Genres");
  populateSelect($("m-cbfc"), data.facets.cbfc_ratings, "All CBFC");
  populateSelect($("m-format"), data.facets.formats, "All Formats");
  populateSelect($("m-district"), data.facets.districts, "All Districts");
  populateSelect($("m-city"), data.facets.cities, "All Cities");

  $("movies-count-label").textContent = `${data.total} matching movies`;
  const tbody = $("movies-tbody");
  tbody.innerHTML = data.items
    .map(
      (m, idx) => `
      <tr class="clickable" data-idx="${idx}">
        <td><strong>${esc(m.title)}</strong><div class="muted">${m.genres.join(", ")}</div></td>
        <td>${m.languages.map((l) => `<span class="badge">${esc(l)}</span>`).join("")}</td>
        <td>${m.cbfc_rating ? `<span class="badge">${esc(m.cbfc_rating)}</span>` : "—"}</td>
        <td>${esc(m.review_rating || "—")}</td>
        <td class="mono">${m.runtime_minutes ? `${m.runtime_minutes}m` : "—"}</td>
        <td class="mono">${m.theatre_count_kerala}</td>
        <td class="mono">${m.cities_running_in.length}</td>
      </tr>`
    )
    .join("");

  tbody.querySelectorAll("tr").forEach((tr) => {
    tr.onclick = () => {
      const m = data.items[Number(tr.dataset.idx)];
      openDrawer(
        m.title,
        `
        <div class="kv-row"><span class="kv-label">Movie ID</span><span class="kv-val mono">${esc(m.movie_id)}</span></div>
        <div class="kv-row"><span class="kv-label">Languages</span><span class="kv-val">${m.languages.join(", ") || "—"}</span></div>
        <div class="kv-row"><span class="kv-label">Genres</span><span class="kv-val">${m.genres.join(", ") || "—"}</span></div>
        <div class="kv-row"><span class="kv-label">CBFC Rating</span><span class="kv-val">${esc(m.cbfc_rating || "—")}</span></div>
        <div class="kv-row"><span class="kv-label">Popularity / Likes</span><span class="kv-val">${esc(m.review_rating || "—")} (${esc(m.rating_source || "n/a")})</span></div>
        <div class="kv-row"><span class="kv-label">Runtime / Release</span><span class="kv-val">${m.runtime_minutes ? m.runtime_minutes + " min" : "—"} · ${esc(m.release_date || "—")}</span></div>
        ${m.synopsis ? `<div class="kv-row"><span class="kv-label">Synopsis</span><span class="kv-val">${esc(m.synopsis)}</span></div>` : ""}
        <div class="kv-row"><span class="kv-label">Unique Theatres / Total Shows</span><span class="kv-val mono">${m.theatre_count_kerala} theatres · ${m.total_shows_kerala || 0} shows</span></div>
        <div class="kv-row"><span class="kv-label">Cities Running In (${m.cities_running_in.length})</span><span class="kv-val">${m.cities_running_in.map((c) => `<span class="badge">${esc(c)}</span>`).join("")}</span></div>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <button class="btn btn-primary btn-sm" onclick="jumpToShowtimes({movie_id:'${esc(m.movie_id)}'})">View Showtimes for Movie</button>
          <a class="btn btn-secondary btn-sm" href="${esc(m.source_url)}" target="_blank" rel="noopener">Open on seats.movie</a>
        </div>`
      );
    };
  });

  renderPagination($("movies-pagination"), data, (p) => {
    state.moviesPage = p;
    loadMovies();
  });
}

function getShowtimeFilters() {
  return {
    district: $("s-district").dataset.pending || $("s-district").value,
    city: $("s-city").dataset.pending || $("s-city").value,
    theatre_id: $("s-theatre").dataset.pending || $("s-theatre").value,
    movie_id: $("s-movie").dataset.pending || $("s-movie").value,
    language: $("s-language").value,
    format: $("s-format").value,
    platform: $("s-platform").value,
    status: $("s-status").value,
    price_min: $("s-pmin").value,
    price_max: $("s-pmax").value,
    sort: $("s-sort").value,
  };
}

async function loadShowtimes() {
  const filters = getShowtimeFilters();
  const data = await apiGet("/api/showtimes", { ...filters, page: state.showtimesPage, page_size: 50 });

  populateSelect($("s-district"), data.facets.districts, "All Districts", filters.district);
  delete $("s-district").dataset.pending;
  populateSelect($("s-city"), data.facets.cities, "All Cities", filters.city);
  populateSelect($("s-theatre"), data.facets.theatres, "All Theatres", filters.theatre_id);
  populateSelect($("s-movie"), data.facets.movies, "All Movies", filters.movie_id);
  delete $("s-city").dataset.pending;
  delete $("s-theatre").dataset.pending;
  delete $("s-movie").dataset.pending;
  populateSelect($("s-language"), data.facets.languages, "All Languages");
  populateSelect($("s-format"), data.facets.formats, "All Formats");
  populateSelect($("s-platform"), data.facets.platforms, "All Platforms");
  populateSelect($("s-status"), data.facets.statuses, "All Statuses");

  $("showtimes-count-label").textContent = `${data.total} matching showtimes`;

  if (data.total === 0) {
    $("showtimes-table-wrap").style.display = "none";
    $("showtimes-pagination").innerHTML = "";
    $("showtimes-empty").style.display = "block";
    $("showtimes-empty").innerHTML = `
      <strong>No showtimes found in this snapshot or filter selection.</strong>
      <p>If this snapshot was created with <code>--skip-showtimes</code>, run the scraper with showtimes enabled:</p>
      <code>python run_kerala_scrape.py --all-kerala --fresh</code>
    `;
    return;
  }

  $("showtimes-empty").style.display = "none";
  $("showtimes-table-wrap").style.display = "block";

  $("showtimes-tbody").innerHTML = data.items
    .map((s) => {
      const priceStr =
        s.price_min !== null && s.price_max !== null
          ? s.price_min === s.price_max
            ? `₹${s.price_min}`
            : `₹${s.price_min}–₹${s.price_max}`
          : "—";
      const links = Object.entries(s.booking_urls || {})
        .map(([plat, url]) => `<a class="btn btn-secondary btn-sm" href="${esc(url)}" target="_blank" rel="noopener">${esc(plat)} ↗</a>`)
        .join(" ");
      const catsStr = (s.seat_categories || [])
        .map((c) => `${c.name || "Tier"}: ₹${c.price ?? "?"}`)
        .join(" · ");
      return `
        <tr>
          <td><strong>${esc(s.show_time)}</strong><div class="muted mono">${esc(s.date)}</div></td>
          <td><strong>${esc(s.movie_title)}</strong><div class="muted">${esc(s.language || "")}</div></td>
          <td>${esc(s.theatre_name)}<div class="muted">${esc(s.city_slug)} · ${esc(s.screen_name || "")}</div></td>
          <td><span class="badge">${esc(s.screen_format || "—")}</span>${s.audio_projection_tags.map((t) => `<span class="badge">${esc(t)}</span>`).join("")}</td>
          <td class="mono">${esc(priceStr)}${catsStr ? `<div class="muted" style="font-size:11px;">${esc(catsStr)}</div>` : ""}</td>
          <td>${statusBadge(s.availability_status)}</td>
          <td>${platformBadge(s.platform_summary)}</td>
          <td>${links || "—"}</td>
        </tr>`;
    })
    .join("");

  renderPagination($("showtimes-pagination"), data, (p) => {
    state.showtimesPage = p;
    loadShowtimes();
  });
}

async function loadDefinitions() {
  if (state.definitionsLoaded) return;
  const data = await apiGet("/api/definitions");
  const entitiesHtml = data.entities
    .map(
      (e) => `
      <div class="card">
        <h3>${esc(e.name)}</h3>
        <p class="muted" style="margin-bottom:10px;">${esc(e.relationship)}</p>
        <table>
          <thead><tr><th>Field</th><th>Type</th><th>Source</th><th>Definition</th></tr></thead>
          <tbody>
            ${e.fields
              .map(
                (f) => `<tr><td class="mono"><strong>${esc(f.field)}</strong></td><td class="mono">${esc(f.type)}</td><td class="mono">${esc(f.source)}</td><td>${esc(f.description)}</td></tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`
    )
    .join("");

  const enumsHtml = Object.entries(data.enums)
    .map(
      ([name, mapping]) => `
      <div class="card">
        <h3>Enum: ${esc(name)}</h3>
        <table>
          <thead><tr><th>Value</th><th>Definition</th></tr></thead>
          <tbody>
            ${Object.entries(mapping)
              .map(([k, v]) => `<tr><td class="mono"><strong>${esc(k)}</strong></td><td>${esc(v)}</td></tr>`)
              .join("")}
          </tbody>
        </table>
      </div>`
    )
    .join("");

  const caveatsHtml = `
    <div class="card">
      <h3>Known Data Caveats</h3>
      <ul>${data.caveats.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
    </div>`;

  $("definitions-container").innerHTML = entitiesHtml + enumsHtml + caveatsHtml;
  state.definitionsLoaded = true;
}

function wireEvents() {
  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.onclick = () => switchTab(b.dataset.tab);
  });

  $("snapshot-select").onchange = (e) => {
    state.snapshot = e.target.value;
    state.theatresPage = 1;
    state.moviesPage = 1;
    state.showtimesPage = 1;
    switchTab(state.activeTab);
  };

  $("download-all-btn").onclick = async () => {
    const url = new URL("/api/export/all", window.location.origin);
    if (state.snapshot) url.searchParams.set("snapshot", state.snapshot);

    // Use the browser's native Save As picker when available. It must be
    // opened directly from this click handler to satisfy browser security rules.
    if (window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: `${state.snapshot?.replace(/\.sqlite$/i, "") || "kerala_seats"}_all.json`,
          types: [{ description: "JSON file", accept: { "application/json": [".json"] } }],
        });
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Download failed (HTTP ${response.status})`);
        const writable = await handle.createWritable();
        await writable.write(await response.blob());
        await writable.close();
      } catch (error) {
        if (error.name !== "AbortError") {
          console.error("Could not save JSON export:", error);
          alert(`Could not download the JSON file: ${error.message}`);
        }
      }
      return;
    }

    // Browsers without the Save As API use their regular download behavior.
    window.location.href = url.toString();
  };

  $("drawer-close").onclick = closeDrawer;
  $("drawer-backdrop").onclick = closeDrawer;

  // Theatre filters
  ["t-q", "t-district", "t-city", "t-chain", "t-platform", "t-format"].forEach((id) => {
    $(id).addEventListener(id === "t-q" ? "input" : "change", () => {
      state.theatresPage = 1;
      loadTheatres();
    });
  });
  $("t-reset").onclick = () => {
    ["t-q", "t-district", "t-city", "t-chain", "t-platform", "t-format"].forEach((id) => ($(id).value = ""));
    state.theatresPage = 1;
    loadTheatres();
  };
  $("theatres-export-btn").onclick = () => {
    window.location.href = buildExportUrl("/api/theatres", getTheatreFilters());
  };

  // Movie filters
  ["m-q", "m-language", "m-genre", "m-cbfc", "m-format", "m-district", "m-city"].forEach((id) => {
    $(id).addEventListener(id === "m-q" ? "input" : "change", () => {
      state.moviesPage = 1;
      loadMovies();
    });
  });
  $("m-reset").onclick = () => {
    ["m-q", "m-language", "m-genre", "m-cbfc", "m-format", "m-district", "m-city"].forEach((id) => ($(id).value = ""));
    state.moviesPage = 1;
    loadMovies();
  };
  $("movies-export-btn").onclick = () => {
    window.location.href = buildExportUrl("/api/movies", getMovieFilters());
  };

  // Showtime filters
  ["s-district", "s-city", "s-theatre", "s-movie", "s-language", "s-format", "s-platform", "s-status", "s-pmin", "s-pmax", "s-sort"].forEach((id) => {
    $(id).addEventListener(id.startsWith("s-p") ? "input" : "change", () => {
      state.showtimesPage = 1;
      loadShowtimes();
    });
  });
  $("s-reset").onclick = () => {
    ["s-district", "s-city", "s-theatre", "s-movie", "s-language", "s-format", "s-platform", "s-status", "s-pmin", "s-pmax"].forEach((id) => ($(id).value = ""));
    $("s-sort").value = "showtime";
    state.showtimesPage = 1;
    loadShowtimes();
  };
  $("showtimes-export-btn").onclick = () => {
    window.location.href = buildExportUrl("/api/showtimes", getShowtimeFilters());
  };
}

async function init() {
  wireEvents();
  await loadSnapshots();
  await loadOverview();
}

init();
