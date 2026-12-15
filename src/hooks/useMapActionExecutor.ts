// Runs the map actions an answer asks for (fly to a place, highlight tracts,
// filter the incident layers, show or hide a layer) on the Mapbox map.
import { useEffect } from "react";
import type { Map as MapboxMap, FilterSpecification } from "mapbox-gl";
import { mapActionActions } from "../stores/mapActionStore";
import type { MapActionBlockData } from "../types/insight";

const HIGHLIGHT_FILL_LAYER_ID = "map-action-highlight-fill";
const HIGHLIGHT_LINE_LAYER_ID = "map-action-highlight-line";

const toNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const toStringList = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item).trim())
      .filter((item) => item.length > 0);
  }
  if (typeof value === "string") {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }
  return [];
};

const toCenter = (value: unknown): [number, number] | null => {
  if (!Array.isArray(value) || value.length < 2) return null;
  const lng = toNumber(value[0]);
  const lat = toNumber(value[1]);
  if (lng === null || lat === null) return null;
  return [lng, lat];
};

const ensureMapActionHighlightLayers = (map: MapboxMap) => {
  if (!map.getLayer(HIGHLIGHT_FILL_LAYER_ID)) {
    map.addLayer({
      id: HIGHLIGHT_FILL_LAYER_ID,
      type: "fill",
      source: "censusBlocks",
      paint: {
        "fill-color": "rgba(255, 159, 67, 0.3)",
        "fill-outline-color": "rgba(255, 159, 67, 0.95)",
      },
      filter: ["==", ["get", "geoid"], ""],
    });
  }

  if (!map.getLayer(HIGHLIGHT_LINE_LAYER_ID)) {
    map.addLayer({
      id: HIGHLIGHT_LINE_LAYER_ID,
      type: "line",
      source: "censusBlocks",
      paint: {
        "line-color": "rgba(255, 127, 17, 0.95)",
        "line-width": 2,
      },
      filter: ["==", ["get", "geoid"], ""],
    });
  }
};

/** Register this map as the one that runs map actions, while it is loaded. */
export default function useMapActionExecutor(
  map: MapboxMap | null,
  isLoaded: boolean
): void {
  useEffect(() => {
    if (!map || !isLoaded) {
      mapActionActions.clearExecutor();
      return;
    }

    mapActionActions.registerExecutor((action: MapActionBlockData) => {
      try {
        if (action.action === "flyTo") {
          const center = toCenter(action.params.center);
          const zoom = toNumber(action.params.zoom) ?? map.getZoom();
          if (!center) return;
          map.flyTo({
            center,
            zoom,
            duration: 900,
          });
          return;
        }

        if (action.action === "highlight") {
          ensureMapActionHighlightLayers(map);
          const geoids = toStringList(action.params.geoids);
          if (geoids.length === 0) return;
          const filterExpression: FilterSpecification = [
            "in",
            ["get", "geoid"],
            ["literal", geoids],
          ];

          if (map.getLayer(HIGHLIGHT_FILL_LAYER_ID)) {
            map.setFilter(HIGHLIGHT_FILL_LAYER_ID, filterExpression);
          }
          if (map.getLayer(HIGHLIGHT_LINE_LAYER_ID)) {
            map.setFilter(HIGHLIGHT_LINE_LAYER_ID, filterExpression);
          }
          return;
        }

        if (action.action === "filter") {
          const reset = action.params.reset === true;
          if (reset) {
            if (map.getLayer("shooting-point")) map.setFilter("shooting-point", null);
            if (map.getLayer("shooting-heat")) map.setFilter("shooting-heat", null);
            return;
          }

          const providedExpression = action.params
            .expression as FilterSpecification | undefined;
          let filterExpression: FilterSpecification | null = null;

          if (Array.isArray(providedExpression)) {
            filterExpression = providedExpression;
          } else {
            const field = String(action.params.field ?? "").trim();
            const values = toStringList(action.params.values);
            const operator = String(action.params.operator ?? "in");

            if (!field) return;

            if (operator === "==" && values.length > 0) {
              filterExpression = ["==", ["get", field], values[0]];
            } else if (operator === "!=" && values.length > 0) {
              filterExpression = ["!=", ["get", field], values[0]];
            } else if (values.length > 0) {
              filterExpression = ["in", ["get", field], ["literal", values]];
            }
          }

          if (!filterExpression) return;
          if (map.getLayer("shooting-point")) {
            map.setFilter("shooting-point", filterExpression);
          }
          if (map.getLayer("shooting-heat")) {
            map.setFilter("shooting-heat", filterExpression);
          }
          return;
        }

        if (action.action === "toggleLayer") {
          const layerId = String(action.params.layerId ?? "").trim();
          const visible = action.params.visible !== false;
          if (!layerId || !map.getLayer(layerId)) return;
          map.setLayoutProperty(
            layerId,
            "visibility",
            visible ? "visible" : "none"
          );
        }
      } catch (error) {
        console.error("Failed to execute map action block", error);
      }
    });

    return () => {
      mapActionActions.clearExecutor();
    };
  }, [isLoaded, map]);
}
