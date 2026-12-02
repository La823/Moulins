"use client";

// The Partners page's map view (was /panel/partners-map). It gets the partners
// already narrowed by the page's tab and search, and adds: a state finder you
// can type into (each state with its count), the chosen state's cities as
// chips, pins coloured by whether the partner uses the app, and the matching
// partners in a list beside the map — click one to fly to its pin.

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, MapPin, MapPinOff, Search, X } from "lucide-react";
import { cardCls } from "@/components/admin/ui/kit";

const INDIA = { lat: 22.5, lng: 79.5 };
// neon, so pins stand out on the map; a dark ring keeps them sharp on any background
const APP = "#00FF85"; // neon green: has logged in
const NEVER = "#FF2BD6"; // neon pink: never logged in

let mapsPromise = null;
function loadGoogleMaps() {
  if (window.google?.maps) return Promise.resolve();
  if (mapsPromise) return mapsPromise;
  mapsPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY}`;
    s.async = true;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
  return mapsPromise;
}

// places as partners typed them: case and spacing ignored when grouping
const norm = (s) => (s || "").trim().replace(/\s+/g, " ").toLowerCase();
// short forms partners type for a state, folded into its name
const STATE_ALIAS = { up: "uttar pradesh", mp: "madhya pradesh", hp: "himachal pradesh", wb: "west bengal", ap: "andhra pradesh", tn: "tamil nadu", uk: "uttarakhand", cg: "chhattisgarh", jk: "jammu and kashmir", "j&k": "jammu and kashmir", "new delhi": "delhi", orissa: "odisha" };
const stateOf = (p) => { const k = norm(p.state).replace(/\./g, ""); return STATE_ALIAS[k] || k; };
const title = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const located = (p) => p.latitude != null && p.longitude != null;

export default function PartnersMap({ partners, nice }) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ? "" : "The Google Maps key isn't set on this server.");
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [findState, setFindState] = useState("");
  const [focus, setFocus] = useState(null);
  const div = useRef(null);
  const map = useRef(null);
  const info = useRef(null);
  const pins = useRef(new Map());

  useEffect(() => {
    if (failed) return;
    loadGoogleMaps()
      .then(() => setReady(true))
      .catch(() => setFailed("Google Maps didn't load."));
  }, [failed]);

  const states = useMemo(() => {
    const m = new Map();
    partners.forEach((p) => { const k = stateOf(p); if (k) m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [partners]);
  const cities = useMemo(() => {
    if (!state) return [];
    const m = new Map();
    partners.forEach((p) => { if (stateOf(p) !== state) return; const k = norm(p.city); if (k) m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [partners, state]);

  const shown = useMemo(
    () => partners.filter((p) => (!state || stateOf(p) === state) && (!city || norm(p.city) === city)),
    [partners, state, city],
  );
  const onMap = shown.filter(located);
  const noState = partners.filter((p) => !stateOf(p)).length;
  const off = shown.length - onMap.length;

  // the map, once
  useEffect(() => {
    if (!ready || !div.current || map.current) return;
    map.current = new window.google.maps.Map(div.current, { center: INDIA, zoom: 5, mapTypeControl: false, streetViewControl: false, fullscreenControl: true });
    info.current = new window.google.maps.InfoWindow();
  }, [ready]);

  // pins for what's shown, fitted
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    pins.current.forEach((pin) => pin.setMap(null));
    pins.current = new Map();
    info.current?.close();
    if (!onMap.length) {
      m.setCenter(INDIA);
      m.setZoom(5);
      return;
    }
    const bounds = new window.google.maps.LatLngBounds();
    onMap.forEach((p) => {
      const position = { lat: p.latitude, lng: p.longitude };
      const pin = new window.google.maps.Marker({
        position,
        map: m,
        title: p.username || p.phone_number,
        icon: { path: window.google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: p.last_login_at ? APP : NEVER, fillOpacity: 1, strokeColor: "#0b1530", strokeWeight: 1.5 },
      });
      pin.addListener("click", () => {
        setFocus(p.id);
        info.current.setContent(
          `<div style="font:13px/1.5 Inter,system-ui,sans-serif;min-width:180px">
            <div style="font-weight:600;font-size:14px;color:#111827">${esc(nice(p.username) || "No name")}</div>
            <div style="color:#4b5563">${esc(p.phone_number)}</div>
            <div style="color:#4b5563">${esc([nice(p.city), nice(p.state)].filter(Boolean).join(", ") || "City not set")}${p.pincode ? ` · ${esc(p.pincode)}` : ""}</div>
            <div style="margin-top:4px;font-weight:500;color:${p.last_login_at ? "#047857" : "#be185d"}">${p.last_login_at ? "Uses the app" : "Never logged in"}</div>
            <a href="/panel/users/${esc(p.id)}" style="display:inline-block;margin-top:6px;color:#4338ca;font-weight:500">Open partner →</a>
          </div>`,
        );
        info.current.open(m, pin);
      });
      pins.current.set(p.id, pin);
      bounds.extend(position);
    });
    if (onMap.length > 1) m.fitBounds(bounds, 48);
    else {
      m.setCenter({ lat: onMap[0].latitude, lng: onMap[0].longitude });
      m.setZoom(11);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, ready]);

  const goTo = (p) => {
    const pin = pins.current.get(p.id);
    if (!pin || !map.current) return;
    map.current.setCenter(pin.getPosition());
    map.current.setZoom(13);
    window.google.maps.event.trigger(pin, "click");
  };

  const pickState = (k) => {
    setState(k);
    setCity("");
    setFindState("");
  };
  const stateList = states.filter(([k]) => !findState || k.includes(norm(findState)));

  return (
    <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
      {/* where */}
      <aside className={`${cardCls} flex flex-col lg:h-[680px] overflow-hidden`}>
        <div className="p-4 border-b border-gray-100">
          {state ? (
            <>
              <button type="button" onClick={() => pickState("")} className="inline-flex items-center gap-1 text-[13px] font-medium text-indigo-700 hover:underline">
                <ChevronLeft className="size-4" /> All states
              </button>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <h3 className="text-[17px] font-semibold text-gray-900">{title(state)}</h3>
                <span className="text-[13px] text-gray-500 tabular-nums">{states.find(([k]) => k === state)?.[1] || 0} partners</span>
              </div>
              {cities.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <CityChip on={!city} onClick={() => setCity("")}>All cities</CityChip>
                  {cities.map(([k, n]) => (
                    <CityChip key={k} on={city === k} onClick={() => setCity(city === k ? "" : k)}>{title(k)} <span className="opacity-60 tabular-nums">{n}</span></CityChip>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex items-baseline justify-between mb-2">
                <h3 className="text-[15px] font-semibold text-gray-900">States</h3>
                {noState > 0 && <span className="text-[12px] text-amber-700">{noState} without a state</span>}
              </div>
              <div className="relative">
                <Search className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input value={findState} onChange={(e) => setFindState(e.target.value)} placeholder="Find a state"
                  onKeyDown={(e) => e.key === "Enter" && stateList.length === 1 && pickState(stateList[0][0])}
                  className="h-9 w-full pl-9 pr-3 rounded-lg border border-gray-300 bg-white text-[14px] focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500" />
              </div>
            </>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          {!state ? (
            stateList.length === 0 ? (
              <p className="p-4 text-[13px] text-gray-500">No state matches.</p>
            ) : (
              <ul className="py-1">
                {stateList.map(([k, n]) => (
                  <li key={k}>
                    <button type="button" onClick={() => pickState(k)} className="w-full flex items-center justify-between gap-3 px-4 py-2 text-left text-[14px] hover:bg-gray-50">
                      <span className="text-gray-800">{title(k)}</span>
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 rounded-full bg-indigo-200" style={{ width: `${Math.max(6, (48 * n) / (states[0]?.[1] || 1))}px` }} />
                        <span className="text-[13px] text-gray-600 tabular-nums w-7 text-right">{n}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <ul className="divide-y divide-gray-100">
              {shown.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => goTo(p)} disabled={!located(p)}
                    className={`w-full px-4 py-2.5 text-left hover:bg-gray-50 disabled:hover:bg-transparent ${focus === p.id ? "bg-indigo-50/60" : ""}`}>
                    <div className="flex items-center gap-2">
                      <span className="size-2.5 rounded-full shrink-0 ring-1 ring-navy-950/60" style={{ background: p.last_login_at ? APP : NEVER }} />
                      <span className="text-[14px] font-medium text-gray-900 truncate">{nice(p.username) || "No name"}</span>
                    </div>
                    <div className="pl-4 text-[12px] text-gray-500">
                      {nice(p.city) || "City not set"}{p.pincode ? ` · ${p.pincode}` : ""}
                      {!located(p) && <span className="text-amber-700"> · not on the map</span>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {state && (
          <div className="px-4 py-2 border-t border-gray-100 text-[12px] text-gray-500">Click a partner to find them on the map.</div>
        )}
      </aside>

      {/* the map */}
      <section className={`${cardCls} overflow-hidden relative`}>
        {failed ? (
          <div className="h-[680px] flex flex-col items-center justify-center gap-2 text-[14px] text-gray-600"><MapPinOff className="size-6 text-gray-400" />{failed}</div>
        ) : !ready ? (
          <div className="h-[680px] bg-gray-50 animate-pulse" />
        ) : (
          <div ref={div} className="h-[680px] w-full" />
        )}
        {ready && !failed && (
          <div className="absolute left-3 bottom-3 rounded-xl bg-white/95 shadow-md ring-1 ring-black/5 px-3 py-2 text-[12px] text-gray-700 space-y-1">
            <div className="font-semibold text-gray-900 tabular-nums">
              <MapPin className="size-3.5 inline -mt-0.5 mr-1" />{onMap.length} on the map
              {state && <> · {title(city || state)}</>}
              {(state || city) && <button type="button" onClick={() => pickState("")} className="ml-1.5 text-gray-400 hover:text-gray-800" aria-label="Show all states"><X className="size-3.5 inline -mt-0.5" /></button>}
            </div>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-full ring-1 ring-navy-950/60" style={{ background: APP }} /> Uses the app</span>
              <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-full ring-1 ring-navy-950/60" style={{ background: NEVER }} /> Never logged in</span>
            </div>
            {off > 0 && (
              <div className="text-amber-700">
                {off} not on the map: no pincode, or one that couldn&apos;t be placed
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function CityChip({ on, onClick, children }) {
  return (
    <button type="button" onClick={onClick}
      className={`h-7 px-2.5 rounded-full text-[12px] font-medium border transition-colors ${on ? "bg-navy-900 text-white border-navy-900" : "bg-white text-gray-700 border-gray-200 hover:border-gray-400"}`}>
      {children}
    </button>
  );
}
