import config from '../../config/index.js';

/**
 * BookMyShow connector configuration.
 * `method` selects the retrieval strategy; every URL/selector is operator
 * supplied (environment variable) - none are guessed in code.
 */
export const bmsConfig = {
  ...config.connectors.bms,
  platformName: 'BookMyShow',
  /** Field aliases seen in authorized BMS exports, mapped to the shared feed shape. */
  fieldAliases: {
    movie: ['movie', 'movieName', 'eventTitle', 'title'],
    theatre: ['theatre', 'theatreName', 'venue', 'venueName'],
    city: ['city', 'region', 'cityName'],
    district: ['district', 'districtName'],
    language: ['language', 'lang'],
    format: ['format', 'screenFormat'],
    date: ['date', 'showDate'],
  },
};

export default bmsConfig;
