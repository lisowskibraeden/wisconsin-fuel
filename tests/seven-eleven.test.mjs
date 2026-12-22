import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {test} from 'node:test';
import {countyModels, distance} from '../site/model.js';
import {collectSevenEleven, parseSevenEleven, SEARCH_AREAS} from '../scripts/seven-eleven.mjs';

const counties = countyModels(JSON.parse(await fs.readFile(new URL('../site/data/counties.geojson',import.meta.url))));
const at = '2026-12-22T03:00:00Z';
const store = {id:46052,brand:{slug:'speedway'},address:'2810 Fish Hatchery Road',city:'Fitchburg',state:'WI',postal_code:'53711',
  lat:43.03,lon:-89.42,fuel_data:{grades:[{abbr:'NMB',price:3599},{abbr:'RUL',price:2959}]}};

test('store search keeps regular prices at Wisconsin 7-Eleven and Speedway stores', () => {
  const [quote] = parseSevenEleven({results:[store]},counties,at);
  assert.equal(quote.price,2.959);
  assert.equal(quote.name,'Speedway');
  assert.equal(quote.countyFips,'55025');
  assert.equal(quote.reportedAt,null);
  assert.equal(quote.observedAt,at);
  assert.equal(quote.timeBasis,'retrieved');
  for (const change of [{state:'IL'},{brand:{slug:'stripes'}},{fuel_data:null},{fuel_data:{grades:[{abbr:'RUL',price:0}]}}]) {
    assert.deepEqual(parseSevenEleven({results:[{...store,...change}]},counties,at),[]);
  }
  assert.throws(() => parseSevenEleven({},counties,at),/no store list/);
});

test('the searches cover every Wisconsin county', () => {
  for (const county of counties) {
    const {type,coordinates} = county.feature.geometry;
    for (const [lng,lat] of coordinates.flat(type === 'Polygon' ? 1 : 2)) {
      assert.ok(SEARCH_AREAS.some(area => distance({lat,lng},{lat:area.lat,lng:area.lon}) * 1.609344 <= area.radius),county.name);
    }
  }
});

test('a refused search stops further requests and keeps the stores already found', async () => {
  let requests = 0;
  const read = async () => {
    if (++requests === 2) throw Error('HTTP 403');
    return JSON.stringify({results:[store]});
  };
  const partial = await collectSevenEleven(read,counties,{pause:0});
  assert.equal(partial.stations.length,1);
  assert.equal(partial.error,'HTTP 403');
  assert.equal(requests,2);
  await assert.rejects(collectSevenEleven(async () => {throw Error('HTTP 429');},counties,{pause:0}),/HTTP 429/);
});
