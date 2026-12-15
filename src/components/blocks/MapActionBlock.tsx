import { memo } from "react";
import type { MapActionBlockData } from "../../types/insight";
import InsightBlock from "./InsightBlock";
import { BlockTypeIcon } from "../../icons/blockTypes";

interface MapActionBlockProps {
  data: MapActionBlockData;
}

const actionLabel: Record<MapActionBlockData["action"], string> = {
  flyTo: "Map moved",
  highlight: "Map highlighted",
  filter: "Map filtered",
  toggleLayer: "Layer updated",
};

const MapActionBlock = ({ data }: MapActionBlockProps) => {
  return (
    <InsightBlock className="py-3" meta={actionLabel[data.action]}>
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span
          className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-accent-foreground"
          aria-hidden="true"
        >
          <BlockTypeIcon type="map" className="h-3.5 w-3.5" />
        </span>
        <p className="m-0">{data.description ? `Map updated: ${data.description}` : "Map updated"}</p>
      </div>
    </InsightBlock>
  );
};

export default memo(MapActionBlock);
