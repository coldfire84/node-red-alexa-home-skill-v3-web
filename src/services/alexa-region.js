'use strict';
///////////////////////////////////////////////////////////////////////////
// Alexa regions and their event gateways.
//
// Amazon: send events to the gateway of the region where the customer's
// Alexa account is ("Send Events to the Alexa Event Gateway"). Alexa sends
// AcceptGrant to the skill's Lambda in that same region, so the region the
// Lambda reports with AcceptGrant is the reliable source. For accounts linked
// before the Lambda reported it, the region is derived from the account's
// country (regionFromCountry below), or, without a country, from the
// continent 0.54 stored in its region field (regionForAccount).
///////////////////////////////////////////////////////////////////////////

const GATEWAYS = {
  NA: 'https://api.amazonalexa.com/v3/events',
  EU: 'https://api.eu.amazonalexa.com/v3/events',
  FE: 'https://api.fe.amazonalexa.com/v3/events',
};
const REGIONS = Object.keys(GATEWAYS);

// The AWS Lambda region Amazon names for each Alexa endpoint region:
// US East (N. Virginia) for North America, Europe (Ireland) for Europe and
// India, US West (Oregon) for the Far East and Australia.
const LAMBDA_REGIONS = {
  'us-east-1': 'NA',
  'eu-west-1': 'EU',
  'us-west-2': 'FE',
};

// By ISO 3166-1 alpha-2 country code, in this order:
// 1. Amazon's table in "Develop Smart Home Skills for Multiple Languages"
//    (developer.amazon.com/en-US/docs/alexa/smarthome/
//    develop-smart-home-skills-in-multiple-languages.html). Countries with
//    an Alexa locale are listed by the locale's country (Arabic (SA) and
//    Spanish (MX) are North America, Hindi (IN) is Europe and India).
//    Belgium, Luxembourg and Switzerland are Europe; Denmark, Finland,
//    Norway, Poland, Portugal, Sweden, Turkey, Argentina, Chile, Colombia,
//    Costa Rica, Peru, Indonesia, Malaysia, the Philippines, Singapore and
//    South Korea are North America, by name.
// 2. Countries that table does not name, by the Amazon site their accounts
//    use. "Develop Skills in Multiple Languages" (developer.amazon.com/
//    en-US/docs/alexa/custom-skills/develop-skills-in-multiple-languages.html)
//    puts customers who registered with a European site (.de, .fr,
//    .co.uk, ...) in Europe, and those who registered with .co.jp or
//    .com.au ("Japan and Australia/New Zealand") in the Far East. The
//    countries each European site serves are listed in "Choose Pricing,
//    Languages, and Distribution for In-Skill Products"
//    (developer.amazon.com/en-US/docs/alexa/in-skill-purchase/
//    isp-language-distribution-pricing.html): amazon.co.uk serves Ireland
//    among others, amazon.de serves Austria and Liechtenstein.
// 3. Every other country is North America (the first table's "Other
//    country").
const EU_COUNTRIES = [
  // Named in the smart home table
  'GB',
  'FR',
  'DE',
  'IT',
  'ES',
  'NL',
  'IN',
  'BE',
  'LU',
  'CH',
  // amazon.co.uk countries the smart home table does not name
  'IE',
  'BG',
  'CY',
  'CZ',
  'EE',
  'GG',
  'GI',
  'GR',
  'HR',
  'HU',
  'LT',
  'LV',
  'MT',
  'RO',
  'SI',
  'SK',
  'UA',
  // amazon.de countries the smart home table does not name
  'AT',
  'LI',
];
const FE_COUNTRIES = ['JP', 'AU', 'NZ'];

/** The Alexa region for an account's country code (any case). */
function regionFromCountry(country) {
  const code = typeof country === 'string' ? country.trim().toUpperCase() : '';
  if (EU_COUNTRIES.includes(code)) return 'EU';
  if (FE_COUNTRIES.includes(code)) return 'FE';
  return 'NA';
}

// The continents 0.54 stored in the account's region field
const CONTINENTS = { Europe: 'EU', Americas: 'NA', Asia: 'FE', Oceania: 'FE' };

/** The Alexa region for an account: by its country, else its continent. */
function regionForAccount(account) {
  const { country, region } = account || {};
  if (typeof country === 'string' && country.trim()) {
    return regionFromCountry(country);
  }
  return CONTINENTS[region] || 'NA';
}

/** The Alexa region for the AWS region a Lambda runs in; undefined if unknown. */
function regionFromLambdaRegion(awsRegion) {
  if (typeof awsRegion !== 'string') return undefined;
  return LAMBDA_REGIONS[awsRegion.trim().toLowerCase()];
}

function gatewayUrl(region) {
  return GATEWAYS[region] || GATEWAYS.NA;
}

module.exports = {
  REGIONS,
  GATEWAYS,
  regionFromCountry,
  regionForAccount,
  regionFromLambdaRegion,
  gatewayUrl,
};
