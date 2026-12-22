import {inside} from '../site/model.js';

export const SEVEN_ELEVEN_SEARCH = 'https://www.7-eleven.com/api/v5/stores/search';
const brands = {'7-eleven':'7-Eleven', speedway:'Speedway'};
const limit = 500;

// The search radius is in kilometers. Together these circles cover every Wisconsin county.
// A single larger circle would fill the result limit with Chicago stores.
export const SEARCH_AREAS = [
  {lat:43, lon:-88.2, radius:120},
  {lat:43.3, lon:-90.2, radius:140},
  {lat:44.7, lon:-88.9, radius:200},
  {lat:45.6, lon:-91.6, radius:190},
];

export function parseSevenEleven(payload, counties, observedAt) {
  if (!Array.isArray(payload?.results)) throw Error('The 7-Eleven response has no store list.');
  return payload.results.flatMap(store => {
    const name = brands[store.brand?.slug];
    const grades = (store.fuel_data?.grades ?? []).filter(grade => grade.abbr === 'RUL');
    // Prices are whole tenths of a cent: 2959 means $2.959.
    const price = grades.length === 1 && Number.isInteger(grades[0].price) ? grades[0].price / 1000 : NaN;
    if (!name || store.state !== 'WI' || !store.id || !store.address || !store.city ||
        !(price >= .5 && price <= 20) || !Number.isFinite(store.lat) || !Number.isFinite(store.lon)) return [];
    const county = counties.find(item => inside([store.lon,store.lat],item.feature.geometry));
    if (!county) return [];
    // The search gives no price-change time, so only the retrieval time is recorded.
    return [{id:'7-eleven:' + store.id,name,address:store.address,city:store.city,state:'WI',postalCode:store.postal_code,
      county:county.name,countyFips:county.id,lat:store.lat,lng:store.lon,fuel:'regular',price,source:'7-Eleven',
      reportedAt:null,observedAt,timeBasis:'retrieved',membership:false,payment:'unspecified',
      url:'https://www.7-eleven.com/locator'}];
  });
}

// A refused search is reported, not retried. Stores found before it are still returned.
export async function collectSevenEleven(read, counties, {pause = 1500} = {}) {
  const stations = new Map();
  let error = null;
  for (const [index, {lat,lon,radius}] of SEARCH_AREAS.entries()) {
    if (index) await new Promise(resolve => setTimeout(resolve,pause));
    try {
      const payload = JSON.parse(await read(SEVEN_ELEVEN_SEARCH,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({lat,lon,radius,features:'',limit,currentLat:lat,currentLon:lon,selectedFeatures:[]})}));
      for (const station of parseSevenEleven(payload,counties,new Date().toISOString())) stations.set(station.id,station);
      if (payload.results.length >= limit) error ??= 'A search reached its result limit.';
    } catch (cause) {
      error = cause.cause?.code || cause.message;
      break;
    }
  }
  if (!stations.size) throw Error(error || 'No Wisconsin prices were returned.');
  return {stations:[...stations.values()],error};
}
