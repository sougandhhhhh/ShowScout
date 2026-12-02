import config from '../../config/index.js';

/**
 * District by Zomato connector configuration. Independent from the BookMyShow
 * connector: it has its own method, endpoints, aliases and rate limits.
 */
export const districtConfig = {
  ...config.connectors.district,
  platformName: 'District by Zomato',
  fieldAliases: {
    movie: ['movie', 'movieName', 'name', 'title'],
    theatre: ['theatre', 'theatreName', 'venue', 'venueName', 'cinema'],
    city: ['city', 'locality', 'cityName'],
    district: ['district', 'districtName'],
    language: ['language', 'lang'],
    format: ['format', 'experience'],
    date: ['date', 'showDate'],
  },
};

export default districtConfig;
