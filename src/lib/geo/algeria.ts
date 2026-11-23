import communesData from "algeria-wilayas-communes/data/communes.json";
import wilayasData from "algeria-wilayas-communes/data/wilayas.json";
import type { CommuneFlat, WilayaFlat } from "algeria-wilayas-communes";

const wilayas = wilayasData.wilayas as WilayaFlat[];
const communes = communesData.communes as CommuneFlat[];

export type WilayaOption = {
  num: number;
  code: string;
  name: string;
  label: string;
};

export const ALGERIA_WILAYAS: WilayaOption[] = wilayas
  .map((w) => ({
    num: w.wilaya_num,
    code: w.code,
    name: w.nom_fr,
    label: `${w.code} - ${w.nom_fr}`,
  }))
  .sort((a, b) => a.num - b.num);

export function getCommunesForWilaya(wilayaIdentifier: string | number): string[] {
  if (!wilayaIdentifier) return [];

  let wilayaNum: number | undefined;
  if (typeof wilayaIdentifier === "number") {
    wilayaNum = wilayaIdentifier;
  } else {
    const trimmed = String(wilayaIdentifier).trim().toLowerCase();
    const found = ALGERIA_WILAYAS.find(
      (w) =>
        w.name.toLowerCase() === trimmed ||
        w.code === trimmed ||
        w.label.toLowerCase() === trimmed
    );
    wilayaNum = found?.num;
  }

  if (wilayaNum === undefined) return [];

  return Array.from(
    new Set(
      communes
        .filter((commune) => commune.wilaya_num === wilayaNum)
        .map((commune) => commune.nom_fr)
    )
  ).sort((a, b) => a.localeCompare(b, "fr"));
}
