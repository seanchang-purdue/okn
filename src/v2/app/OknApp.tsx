"use client";

// The redesigned page: the Mapbox map with floating controls and the ask box
// over it, and the Insights panel with the chat threads on the right. This
// component only joins the parts; each part takes its data through props.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useStore } from "@nanostores/react";
import { Figtree, Newsreader } from "next/font/google";
import "mapbox-gl/dist/mapbox-gl.css";
import "../v2.css";
import { CITIES, DEFAULT_CITY } from "../../config/cities";
import useGeographySearch from "../../hooks/useGeographySearch";
import useMapActionExecutor from "../../hooks/useMapActionExecutor";
import useMapbox from "../../hooks/useMapbox";
import { mapActionActions } from "../../stores/mapActionStore";
import { wsMapLoading, wsMapStatusMessage } from "../../stores/websocketStore";
import { fetchHeatmapGeoJSON } from "../../utils/map/heatmap";
import {
  activateThread,
  connectionState,
  engine,
  mapShownFor,
  markConversationRestart,
  startEngine,
} from "../engine/engine";
import { MessageList } from "../message";
import { InsightsPanel, Resizer } from "../panel";
import {
  AskBox,
  Legend,
  LoadingBadge,
  MapBadge,
  OpenPanelButton,
  Toolbar,
  ZoomButtons,
  type FilterValues,
  type LayerToggle,
} from "../stage";
import {
  clearMemory,
  deleteThread,
  estimateTokens,
  hydrateThreads,
  newThread,
  runningMessage,
  setDepth,
  setPanelOpen,
  setPanelWidth,
  switchThread,
  threadsStore,
  toggleFigure,
  toggleSteps,
} from "../threads/store";

const figtree = Figtree({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-figtree",
});
const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["500"],
  variable: "--font-newsreader",
});

const NO_FILTERS: FilterValues = { fatalOnly: false, fromYear: null, toYear: null };

// One request for every city and every year exhausts the server's memory, so a
// filtered load always names one city: the one nearest the centre of the view.
const nearestCity = (lng: number, lat: number) =>
  CITIES.reduce((best, city) => {
    const distance = (c: typeof city) =>
      (c.center[0] - lng) ** 2 + (c.center[1] - lat) ** 2;
    return distance(city) < distance(best) ? city : best;
  }, CITIES[0]);

const filtersAreActive = (filters: FilterValues) =>
  filters.fatalOnly || filters.fromYear !== null || filters.toYear !== null;

const periodOf = (filters: FilterValues) => {
  if (filters.fromYear === null && filters.toYear === null) return "Last 3 years";
  const from = filters.fromYear ?? filters.toYear;
  const to = filters.toYear ?? filters.fromYear;
  return from === to ? String(from) : `${from}–${to}`;
};

export default function OknApp() {
  const state = useStore(threadsStore);
  const connection = useStore(connectionState);
  const shownFor = useStore(mapShownFor);
  const mapLoading = useStore(wsMapLoading);
  const mapStatusMessage = useStore(wsMapStatusMessage);

  const [question, setQuestion] = useState("");
  const [openSource, setOpenSource] = useState<{
    messageId: string;
    sourceId: string;
  } | null>(null);
  const [filters, setFilters] = useState<FilterValues>(NO_FILTERS);
  const [filterNote, setFilterNote] = useState<{
    label: string;
    count: number | null;
  } | null>(null);
  const [loadingText, setLoadingText] = useState<string | null>(null);

  const {
    mapContainer,
    map,
    isLoaded,
    mapDataError,
    toggleCensusLayers,
    censusLayersVisible,
    resourcesLayerVisible,
    setResourcesLayerVisibility,
    toggleHeatmapLayer,
    heatmapVisible,
    updateShootingData,
    businessLayerVisible,
    setBusinessLayerVisibility,
  } = useMapbox({ center: DEFAULT_CITY.center, zoom: DEFAULT_CITY.zoom });
  useMapActionExecutor(map, isLoaded);

  const search = useGeographySearch();

  // The saved threads are read after the first paint, so the server and the
  // browser render the same first page.
  useEffect(() => {
    hydrateThreads();
    // A page load is a new connection, so a saved thread starts a new
    // conversation with the server.
    markConversationRestart();
    if (window.innerWidth <= 860) setPanelOpen(false);
    return startEngine();
  }, []);

  // The map fills its grid cell; the cell changes with the panel.
  useEffect(() => {
    if (!map) return;
    const frame = requestAnimationFrame(() => map.resize());
    return () => cancelAnimationFrame(frame);
  }, [map, state.panelOpen, state.panelWidth]);

  const activeThread = useMemo(
    () =>
      state.threads.find((thread) => thread.id === state.activeId) ??
      state.threads[0],
    [state]
  );
  const busy = runningMessage(state) !== null;
  const tokens = useMemo(() => estimateTokens(activeThread), [activeThread]);
  const shownMessage = useMemo(() => {
    for (const thread of state.threads) {
      const found = thread.messages.find((message) => message.id === shownFor);
      if (found && found.role === "asst") return found;
    }
    return null;
  }, [state, shownFor]);

  const ask = useCallback((text: string, followUp = false) => {
    engine.ask(text, { followUp });
    setQuestion("");
    setPanelOpen(true);
  }, []);

  const changeThread = useCallback((id: string) => {
    switchThread(id);
    setOpenSource(null);
    activateThread();
  }, []);

  const startThread = useCallback(() => {
    newThread();
    setOpenSource(null);
    activateThread();
  }, []);

  const removeThread = useCallback((id: string) => {
    const wasActive = threadsStore.get().activeId === id;
    deleteThread(id);
    if (wasActive) {
      setOpenSource(null);
      activateThread();
    }
  }, []);

  const resetMap = useCallback(() => {
    mapActionActions.execute({ action: "filter", params: { reset: true } });
    mapShownFor.set(null);
  }, []);

  const applyFilters = useCallback(
    async (next: FilterValues) => {
      setFilters(next);
      if (!map) return;
      if (!filtersAreActive(next)) {
        setFilterNote(null);
        setLoadingText("Loading the incident records…");
        try {
          const today = new Date();
          const from = new Date(today);
          from.setFullYear(today.getFullYear() - 3);
          const day = (d: Date) => d.toISOString().slice(0, 10);
          updateShootingData(
            await fetchHeatmapGeoJSON({ start_date: day(from), end_date: day(today) })
          );
        } finally {
          setLoadingText(null);
        }
        return;
      }
      const centre = map.getCenter();
      const city = nearestCity(centre.lng, centre.lat);
      const from = next.fromYear ?? next.toYear;
      const to = next.toYear ?? next.fromYear;
      setLoadingText(`Loading the incident records for ${city.name}…`);
      try {
        const data = await fetchHeatmapGeoJSON({
          source_city: city.sourceCity,
          ...(from !== null && to !== null
            ? { start_date: `${from}-01-01`, end_date: `${to}-12-31` }
            : { time_range: "all" as const }),
          ...(next.fatalOnly ? { fatal_only: true } : {}),
        });
        updateShootingData(data);
        setFilterNote({
          label: `${city.name} · ${periodOf(next)}${next.fatalOnly ? " · fatal only" : ""}`,
          count: data.metadata?.count ?? data.features.length,
        });
      } catch {
        setFilterNote({
          label: `${city.name}: the filtered records did not load`,
          count: null,
        });
      } finally {
        setLoadingText(null);
      }
    },
    [map, updateShootingData]
  );

  const layers: LayerToggle[] = [
    { id: "heatmap", label: "Incident density", on: heatmapVisible },
    { id: "census", label: "Census tracts", on: censusLayersVisible },
    { id: "resources", label: "Community resources", on: resourcesLayerVisible },
    { id: "businesses", label: "Businesses", on: businessLayerVisible },
  ];
  const toggleLayer = (id: string) => {
    if (id === "heatmap") toggleHeatmapLayer();
    if (id === "census") toggleCensusLayers();
    if (id === "resources") setResourcesLayerVisibility(!resourcesLayerVisible);
    if (id === "businesses") setBusinessLayerVisibility(!businessLayerVisible);
  };

  const pickPlace = (id: string) => {
    // The last row of the search results sends the typed words to the assistant.
    if (id === "ask") {
      if (search.query.trim()) ask(search.query);
      search.clear();
      return;
    }
    const place = search.results.find((result) => result.id === id);
    if (!place || !map) return;
    if (place.bbox) {
      map.fitBounds(
        [
          [place.bbox[0], place.bbox[1]],
          [place.bbox[2], place.bbox[3]],
        ],
        { padding: 40, duration: 1000 }
      );
    } else {
      map.flyTo({ center: place.center, zoom: 11, duration: 1000 });
    }
    search.clear();
  };

  const flyToCity = (cityId: string) => {
    const city = CITIES.find((candidate) => candidate.key === cityId);
    if (city && map) map.flyTo({ center: city.center, zoom: city.zoom, duration: 1000 });
  };

  const badge = shownMessage?.map
    ? { label: shownMessage.map.label, count: null, onReset: resetMap }
    : filterNote
      ? { ...filterNote, onReset: () => void applyFilters(NO_FILTERS) }
      : null;
  const loading =
    loadingText ??
    (mapLoading ? mapStatusMessage || "Updating the map…" : null) ??
    (!isLoaded && !mapDataError ? "Loading the incident records…" : null);

  return (
    <div className={`okn2 ${figtree.variable} ${newsreader.variable}`}>
      <div
        className="okn"
        id="app"
        data-panel={state.panelOpen ? 1 : 0}
        style={{ ["--ins-w" as string]: `${state.panelWidth}px` }}
      >
        <section className="stage" id="stage" aria-label="Map">
          <div ref={mapContainer} className="mapfill" />
          <Toolbar
            search={{
              query: search.query,
              results: search.results.map((result) => ({
                id: result.id,
                label: result.label,
                detail: result.fullName,
              })),
              loading: search.loading,
              onQuery: search.setQuery,
              onPick: pickPlace,
            }}
            layers={layers}
            onToggleLayer={toggleLayer}
            filters={filters}
            onFilters={(next) => void applyFilters(next)}
            filtersActive={filtersAreActive(filters)}
            dataCubeHref="/datacube"
          />
          {badge && <MapBadge {...badge} />}
          {!state.panelOpen && <OpenPanelButton onOpen={() => setPanelOpen(true)} />}
          <ZoomButtons
            onZoom={(delta) => (delta > 0 ? map?.zoomIn() : map?.zoomOut())}
          />
          <div className="bl">
            <Legend
              title="Incident density"
              period={filterNote ? periodOf(filters) : "Last 3 years"}
              count={filterNote?.count ?? null}
            />
          </div>
          {mapDataError && <LoadingBadge text={mapDataError} />}
          {!mapDataError && loading && <LoadingBadge text={loading} />}
          <AskBox
            value={question}
            onChange={setQuestion}
            onSubmit={() => ask(question)}
            onStop={engine.stop}
            busy={busy}
            depth={state.depth}
            onDepth={setDepth}
            placeholder="Ask about gun violence…"
          />
        </section>
        <Resizer width={state.panelWidth} onResize={setPanelWidth} />
        <InsightsPanel
          state={state}
          connection={connection}
          tokens={tokens}
          coverage={[]}
          totalIncidents={null}
          openSource={openSource}
          onNewThread={startThread}
          onSwitchThread={changeThread}
          onDeleteThread={removeThread}
          onClosePanel={() => setPanelOpen(false)}
          onClearMemory={() => {
            clearMemory(activeThread.id);
            activateThread();
          }}
          onAsk={(text) => ask(text)}
          onFlyToCity={flyToCity}
          onOpenSource={(messageId, sourceId) => setOpenSource({ messageId, sourceId })}
          onCloseSource={() => setOpenSource(null)}
          onShowSourceOnMap={(messageId) => engine.showOnMap(messageId)}
        >
          <MessageList
            thread={activeThread}
            openSource={openSource}
            mapShownFor={shownFor}
            onAsk={ask}
            onRetry={engine.retry}
            onToggleSteps={toggleSteps}
            onToggleFigure={toggleFigure}
            onShowOnMap={engine.showOnMap}
            onOpenSource={(messageId, sourceId) => setOpenSource({ messageId, sourceId })}
          />
        </InsightsPanel>
      </div>
    </div>
  );
}
