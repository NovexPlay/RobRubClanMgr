// Simple icons drawn for this site. Each is a set of strokes on a 24 by 24 grid.
const P = {
  house: "M3 11 12 4l9 7M6 9.5V20h12V9.5M10 20v-6h4v6", deed: "M6 3h9l4 4v14H6zM15 3v4h4M9 11h7M9 14.5h7M9 18h3", town: "M3 20V10l4-3 4 3v10M11 20V6l5-3 5 3v14M2 20h20M7 13v2M16 9v2M16 14v2",
  fence: "M4 21V8l2-3 2 3v13M10 21V8l2-3 2 3v13M16 21V8l2-3 2 3v13M3 12h18M3 17h18", wire: "M2 9c4 0 4 6 8 6s4-6 8-6h4M2 15c4 0 4-6 8-6s4 6 8 6h4M6 5l2 4M16 5l-2 4M6 19l2-4M16 19l-2-4",
  bolt: "M13 2 5 13h6l-1 9 9-12h-6z", bell: "M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4M12 5V3", leaf: "M12 21v-9M12 12C5 13 3 8 4 4c6 0 9 3 8 8zM12 15c6 1 8-3 8-7-5 0-8 2-8 7z",
  table: "M2 9h20M4 9v11M20 9v11M4 15h16M8 9V5M12 9V3M16 9V5", fan: "M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 10c-3-2-2-7 1-7s3 4 0 7M14 12c2-3 7-2 7 1s-4 3-7 0M12 14c3 2 2 7-1 7s-3-4 0-7M10 12c-2 3-7 2-7-1s4-3 7 0",
  drop: "M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11zM9 15a3 3 0 0 0 3 3", flask: "M9 3h6M10 3v6L4 19a1.500 1.500 0 0 0 1.500 2h13a1.500 1.500 0 0 0 1.500-2L14 9V3M7 15h10", tank: "M7 6h10v13H7zM9 3h6v3H9zM7 10h10M10 14h4M5 21h14",
  cold: "M12 2v20M3.500 7l17 10M20.500 7l-17 10M9.500 3.500 12 6l2.500-2.500M9.500 20.500 12 18l2.500 2.500", steam: "M5 14h14l-2 7H7zM8 10c-2-2 2-3 0-6M12 10c-2-2 2-3 0-6M16 10c-2-2 2-3 0-6",
  van: "M2 17V6h12v11M14 9h4l4 4v4h-3M2 17h2M9 17h5M4 17a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0-5 0M14 17a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0-5 0", car: "M3 16v-4l3-1 3-4h6l4 4 2 1v4h-2M3 16h1M9 16h6M4 16a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0-5 0M15 16a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0-5 0",
  bag: "M4 9h16l-1 11H5zM8 9V6a4 4 0 0 1 8 0v3M9 13h6", chip: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4", bench: "M2 10h20v3H2zM5 13v8M19 13v8M7 10V5h6v5M16 10V7",
  box: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10", rack: "M4 3v18M20 3v18M4 7h16M4 13h16M4 19h16M8 7V4M14 13v-3M9 19v-3", gem: "M6 4h12l4 6-10 11L2 10zM2 10h20M9 10l3 11 3-11M9 10l3-6 3 6", tool: "M4 9h16v11H4zM9 9V6h6v3M4 14h16M12 12.500v3",
};
const MATCH = [[/settlement/i, "town"], [/plot title/i, "deed"], [/house|landlord/i, "house"], [/wire/i, "wire"], [/fence/i, "fence"], [/fuse/i, "bolt"], [/alarm/i, "bell"], [/grow table/i, "table"], [/grow|weed/i, "leaf"], [/^fan/i, "fan"], [/pump/i, "drop"],
  [/reactor|reagent/i, "tank"], [/freezer/i, "cold"], [/evaporator/i, "steam"], [/laboratory|^meth$/i, "flask"], [/lab table/i, "table"], [/van|titan|vehicles/i, "van"], [/tensa|dealer/i, "car"], [/trunk|bag/i, "bag"], [/ecu/i, "chip"],
  [/collection/i, "gem"], [/rack|furnisher/i, "rack"], [/cargo/i, "box"], [/workbench/i, "bench"], [/tool/i, "tool"]];
export function icon(name, cls = "ico") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("class", cls); svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", P[(MATCH.find(([re]) => re.test(name)) || [0, "box"])[1]]);
  svg.append(path);
  return svg;
}
