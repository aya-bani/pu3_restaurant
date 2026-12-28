// PU3's own dish photos (from its online ordering page). Import photos from here so size and
// alternative text always travel with the file.
import ambengSolo from "@/assets/food/ambeng-solo.webp";
import ayamBumbu from "@/assets/food/ayam-bumbu.webp";
import ayamLemak from "@/assets/food/ayam-lemak.webp";
import bentoExecutive from "@/assets/food/bento-executive.webp";
import kuehLopis from "@/assets/food/kueh-lopis.webp";
import lontongKering from "@/assets/food/lontong-kering.webp";
import nasiRawon from "@/assets/food/nasi-rawon.webp";
import platterBasic from "@/assets/food/platter-basic.webp";
import platterRoyal2 from "@/assets/food/platter-royal-2.webp";
import platterRoyal from "@/assets/food/platter-royal.webp";
import rendang from "@/assets/food/rendang.webp";
import rotiKirai from "@/assets/food/roti-kirai.webp";
import sambalUdang from "@/assets/food/sambal-udang.webp";
import sopEkor from "@/assets/food/sop-ekor.webp";
import tahuTelur from "@/assets/food/tahu-telur.webp";
import tehTarik from "@/assets/food/teh-tarik.webp";

export type FoodPhoto = { src: string; width: number; height: number; alt: string };

const photo = (src: string, width: number, height: number, alt: string): FoodPhoto => ({
  src,
  width,
  height,
  alt,
});

export const PHOTOS = {
  platterRoyal: photo(
    platterRoyal,
    1500,
    999,
    "A nasi ambeng platter on banana leaf: rice in the centre, ringed by rendang, sambal and side dishes",
  ),
  platterRoyalCutout: photo(
    platterRoyal2,
    1000,
    1000,
    "PU3's Royal nasi ambeng platter seen from above, with rice surrounded by a dozen dishes",
  ),
  platterBasic: photo(platterBasic, 1200, 799, "A nasi ambeng platter for sharing on banana leaf"),
  ambengSolo: photo(ambengSolo, 1100, 732, "A single plate of nasi ambeng"),
  bentoExecutive: photo(
    bentoExecutive,
    800,
    800,
    "PU3's Executive Ambeng Bento with chicken, vegetables and rice",
  ),
  rendang: photo(rendang, 1000, 666, "Beef rendang in a dark bowl on banana leaf"),
  ayamLemak: photo(ayamLemak, 666, 1000, "Ayam lemak cili padi in golden coconut gravy"),
  ayamBumbu: photo(ayamBumbu, 1000, 666, "Ayam bumbu, marinated fried chicken"),
  sopEkor: photo(sopEkor, 666, 1000, "Sop ekor, oxtail soup with vegetables"),
  tahuTelur: photo(tahuTelur, 666, 1000, "Tahu telur topped with shredded carrot in dark sauce"),
  sambalUdang: photo(sambalUdang, 1000, 666, "Prawns and petai in red sambal"),
  nasiRawon: photo(nasiRawon, 666, 1000, "Nasi rawon with rice, beef and sambal"),
  lontongKering: photo(lontongKering, 1000, 1000, "A lontong kering set on banana leaf"),
  rotiKirai: photo(rotiKirai, 1000, 666, "Lacy roti kirai with chicken curry"),
  kuehLopis: photo(kuehLopis, 666, 1000, "Kueh lopis with grated coconut and palm sugar syrup"),
  tehTarik: photo(tehTarik, 800, 800, "Two glasses of hot teh tarik beside a 3-litre carrier"),
} as const;
