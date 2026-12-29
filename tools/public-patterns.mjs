import { sources,bcRoot,additionalOperatorURLs } from '../relay/sources.mjs';
import { hubURL } from '../web/app/czech-hub.js';
// Shared by both native network clients. Match the entire URL. A public
// resource always uses a credential-free GET, separate from the relay.
const exact=url=>url.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&');
export const allowedPublic=[
  ...Object.values(sources).map(exact),
  ...Object.values(additionalOperatorURLs).map(exact),
  exact(hubURL),
  exact('https://liftradar.eu/json/index.json'),
  exact('https://liftradar.eu/json/')+'[a-z]{2}/[a-z0-9][a-z0-9-]{0,99}\\.details\\.json',
  exact(bcRoot)+'SnowAll/[1-9][A-Z][0-9]{2}P\\.csv',
  exact('https://opendata.chmi.cz/meteorology/climate/recent/data/daily/')+
    '(?:[01][0-9]/)?dly-0-203-0-(?:11420|11430|11301156001)-20[0-9]{4}\\.json',
  exact('https://regions.avalanches.org/micro-regions/latest/')+
    '(?:AT-07|AT-02|IT-32-BZ|IT-32-TN)_micro-regions\\.geojson\\.json',
  exact('https://api.open-meteo.com/v1/forecast?latitude=')+'-?[0-9]{1,2}\\.[0-9]{3}&longitude=-?[0-9]{1,3}\\.[0-9]{3}'+
    exact('&hourly=temperature_2m,snowfall,wind_speed_10m,wind_gusts_10m,wind_direction_10m,freezing_level_height&past_days=31&forecast_days=6&timezone=auto&timeformat=unixtime'),
  exact('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/')+'[0-9]{1,2}/[0-9]{1,5}/[0-9]{1,5}\\.png',
  exact('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/')+
    '[0-9]{4}-[0-9]{2}-[0-9]{2}/GoogleMapsCompatible_Level9/[0-9]/[0-9]{1,3}/[0-9]{1,3}\\.jpg'
];
