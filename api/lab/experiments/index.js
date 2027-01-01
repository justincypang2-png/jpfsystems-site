// Every experiment the lab can run. To add one: write experiments/<id>.js exporting { id, run }, add it to this list,
// add a row to the experiments table, and add a test in api/engine/test/lab.test.mjs.
import ebayAsia from './ebay-asia.js';
import openEveryShop from './open-every-shop.js';
import claudeWebSearch from './claude-web-search.js';
import shopPermissions from './shop-permissions.js';
import noMatchRescue from './no-match-rescue.js';
import webgainsBoxFeed from './webgains-box-feed.js';
import noClickList from './no-click-list.js';
import ownEngine from './own-engine.js';
import priceHistoryBadges from './price-history-badges.js';
import themeNotItem from './theme-not-item.js';
import noClickWhy from './no-click-why.js';
import partsNotProducts from './parts-not-products.js';
import variantNotItem from './variant-not-item.js';
import sameProductGrouping from './same-product-grouping.js';
import searchSpeed from './search-speed.js';
import abroadTooCheap from './abroad-too-cheap.js';
import amazonSiteReader from './amazon-site-reader.js';

export const EXPERIMENTS = Object.fromEntries([ebayAsia, openEveryShop, claudeWebSearch, shopPermissions, noMatchRescue, webgainsBoxFeed, noClickList, ownEngine, priceHistoryBadges, themeNotItem, noClickWhy, partsNotProducts, variantNotItem, sameProductGrouping, searchSpeed, abroadTooCheap, amazonSiteReader].map(e => [e.id, e]));
