// What the game knows about an area before any of its files are loaded, and
// the few traits of a landscape that its files do not state.
export type Place = readonly [name: string, east: number, north: number];
export type AreaInfo = {
  id: string;
  name: string;
  launch: string;
  /** Ground at the launch in metres above sea level. */
  altitude: number;
  /** Size of the whole package. Phones may load it over a mobile network. */
  megabytes: number;
  landing?: string;
  peaks: readonly Place[];
  /** Open planned route and triangle, in metres from the landing field. */
  open: readonly [number, number][];
  triangle: readonly [number, number][];
  /** Lowest height the coloured relief of the route map distinguishes. */
  lowland: number;
  /** Height of the fair-weather clouds without thermals over an area whose
      photographs reach across the whole valley. */
  clouds?: number;
  /** Farmhouses with slate, timber balconies and gabled roofs. */
  alpineHouses?: boolean;
  /** Most measured trees are firs instead of chestnuts, oaks and beeches. */
  conifers?: boolean;
};

export const areas: readonly AreaInfo[] = [
  {
    id: "monte-baldo",
    name: "Monte Baldo",
    launch: "Tratto Spino",
    altitude: 1739,
    megabytes: 9,
    peaks: [],
    open: [
      [2050, -255],
      [1000, -125],
      [0, 0],
    ],
    // Along the ridge to the south, back north and out to the lake.
    triangle: [
      [2790, -2940],
      [3210, 840],
      [300, -1000],
    ],
    lowland: 0,
  },
  {
    id: "fassatal",
    name: "Fassatal",
    launch: "Col Rodella",
    altitude: 2361,
    megabytes: 92,
    landing: "Ischia · Campitello",
    peaks: [
      ["Rosengarten", -9842, -2445],
      ["Marmolada", 7749, -4625],
      ["Belvedere", 4033, -185],
      ["Langkofel", -1136, 5427],
      ["Piz Boè", 5984, 3645],
    ],
    // Belvedere, Ciampac and the meadow at Campitello.
    open: [
      [4000, -210],
      [480, -3980],
      [0, 0],
    ],
    triangle: [
      [500, 1900],
      [4300, -350],
      [480, -3980],
    ],
    lowland: 1200,
    clouds: 3800,
    alpineHouses: true,
    conifers: true,
  },
  {
    id: "bassano",
    name: "Bassano",
    launch: "Tappeti",
    altitude: 831,
    megabytes: 40,
    landing: "Garden Relais · Semonzo",
    peaks: [
      ["Monte Grappa", 1076, 7439],
      ["Monte Asolone", -3105, 7466],
      ["Col Campeggia", -3338, 3169],
      ["Col Moschin", -7073, 5968],
      ["Monte Palon", 5708, 8588],
      ["Monte Caina", -7234, 532],
    ],
    // Panettone, Cima della Mandria and the field in Semonzo.
    open: [
      [1450, 6000],
      [4500, 8150],
      [0, 0],
    ],
    // Casette, Panettone and the ridge of the Colli Alti.
    triangle: [
      [-1350, 2400],
      [1450, 6100],
      [-3300, 5600],
    ],
    lowland: 0,
    clouds: 2400,
  },
  {
    id: "nebelhorn",
    name: "Nebelhorn",
    launch: "Edmund-Probst-Haus",
    altitude: 1918,
    megabytes: 34,
    landing: "Oybele · Oberstdorf",
    peaks: [
      ["Nebelhorn", 4081, 2248],
      ["Großer Daumen", 6578, 4441],
      ["Rubihorn", 2050, 2493],
      ["Höfats", 4616, -3831],
      ["Hochvogel", 11187, -2368],
      ["Fellhorn", -5311, -5678],
      ["Mädelegabel", 568, -11200],
    ],
    // Großer Daumen, Rubihorn and the field at the edge of Oberstdorf.
    open: [
      [6550, 4250],
      [2050, 2400],
      [0, 0],
    ],
    // Rubihorn, Großer Daumen and Laufbacher Eck.
    triangle: [
      [2050, 2400],
      [6400, 4200],
      [6950, -900],
    ],
    lowland: 700,
    clouds: 2800,
    alpineHouses: true,
    conifers: true,
  },
];

export const areaInfo = (id: string) => areas.find((a) => a.id === id);
