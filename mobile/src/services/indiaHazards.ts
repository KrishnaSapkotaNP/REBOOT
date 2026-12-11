import { reverseGeocodeAsync } from 'expo-location';
import history from './india-disaster-history.json';
import type { PositionFix } from '../utils/position';

type Counts = Record<string, number>;
const byRegion: Record<string, { events: Counts; districts: Record<string, Counts> }> = history;
const aliases: Record<string, string> = {
  'andaman and nicobar islands': 'andaman and nicobar',
  orissa: 'odisha',
  'national capital territory of delhi': 'nct of delhi',
  delhi: 'nct of delhi',
  'new delhi': 'nct of delhi',
  pondicherry: 'puducherry',
  uttaranchal: 'uttarakhand',
};

export type HazardLookup =
  | { status: 'outside-india' | 'unavailable' }
  | { status: 'covered'; region: string; district?: string; events: [string, number][] }
  | { status: 'uncovered'; region: string };

function keyFor(name: string) {
  return name.trim().toLowerCase().replace(/&/g, ' and ').replace(/\s+/g, ' ');
}

export function lookupRegionalHistory(
  countryCode?: string | null,
  region?: string | null,
  district?: string | null,
): HazardLookup {
  if (!countryCode) return { status: 'unavailable' };
  if (countryCode.toUpperCase() !== 'IN') return { status: 'outside-india' };
  if (!region) return { status: 'unavailable' };

  const name = keyFor(region);
  const key = Object.hasOwn(aliases, name) ? aliases[name] : name;
  if (!Object.hasOwn(byRegion, key)) return { status: 'uncovered', region };

  const regional = byRegion[key];
  const districtKey = district ? keyFor(district).replace(/ district$/, '') : '';
  const hasDistrict = Object.hasOwn(regional.districts, districtKey);
  const counts = hasDistrict ? regional.districts[districtKey] : regional.events;
  return {
    status: 'covered',
    region,
    district: hasDistrict ? district ?? undefined : undefined,
    events: Object.entries(counts).filter(([, count]) => count >= 2)
      .sort(([typeA, countA], [typeB, countB]) => countB - countA || typeA.localeCompare(typeB)),
  };
}

export async function lookupIndiaHazards(fix: PositionFix): Promise<HazardLookup> {
  try {
    const [address] = await reverseGeocodeAsync(fix);
    return lookupRegionalHistory(address?.isoCountryCode, address?.region, address?.subregion);
  } catch {
    return { status: 'unavailable' };
  }
}
