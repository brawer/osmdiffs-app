// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The social networks, messengers and review sites that a place's
// contact:* tags link to, with their names and logos for the contact
// card: those with 50 or more tags in OpenStreetMap, by taginfo's count of
// December 2026, where there is a logo. Habr is left out, as its logo is
// about half as large as all others together, and Max, as the logo of that
// name in Simple Icons is another Max's, not the messenger's.
//
// The logos come from Simple Icons (CC0-1.0, the simple-icons package).
// Only the ones imported here end up in the bundle. Simple Icons doesn't
// have LinkedIn's, so that one is our own drawing.

import {
  siBluesky,
  siBookingdotcom,
  siFacebook,
  siFlickr,
  siFoursquare,
  siInstagram,
  siLine,
  siLivejournal,
  siMastodon,
  siMessenger,
  siOdnoklassniki,
  siPinterest,
  siSnapchat,
  siSpotify,
  siTelegram,
  siThreads,
  siTiktok,
  siTripadvisor,
  siTumblr,
  siViber,
  siVimeo,
  siVk,
  siWechat,
  siWhatsapp,
  siX,
  siXing,
  siYelp,
  siYoutube,
} from 'simple-icons';

export interface SocialNetwork {
  name: string;
  // The logo, as one path in a 24×24 box.
  path: string;
  // The brand's colour, for light paper; without one, the text colour.
  color?: string | undefined;
}

function network(icon: { title: string; path: string; hex: string }, name = icon.title): SocialNetwork {
  return { name, path: icon.path, color: `#${icon.hex}` };
}

const LINKEDIN: SocialNetwork = {
  name: 'LinkedIn',
  path: 'M3 1h18a2 2 0 0 1 2 2v18a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2zM4.5 9.5v10h3.2v-10zM6.1 4.4a1.85 1.85 0 1 0 0 3.7a1.85 1.85 0 0 0 0-3.7zM9.8 9.5v10H13v-5.2c0-1.5.6-2.3 1.8-2.3s1.7.8 1.7 2.3v5.2h3.2v-5.9c0-2.8-1.4-4.3-3.6-4.3c-1.5 0-2.5.6-3.1 1.6V9.5z',
  color: '#0A66C2',
};

const ODNOKLASSNIKI = network(siOdnoklassniki);

const NETWORKS: ReadonlyMap<string, SocialNetwork> = new Map([
  ['contact:bluesky', network(siBluesky)],
  ['contact:booking', network(siBookingdotcom)],
  ['contact:facebook', network(siFacebook)],
  ['contact:flickr', network(siFlickr)],
  ['contact:foursquare', network(siFoursquare)],
  ['contact:instagram', network(siInstagram)],
  ['contact:line', network(siLine)],
  ['contact:linkedin', LINKEDIN],
  ['contact:livejournal', network(siLivejournal)],
  ['contact:mastodon', network(siMastodon)],
  ['contact:messenger', network(siMessenger)],
  ['contact:odnoklassniki', ODNOKLASSNIKI],
  ['contact:ok', ODNOKLASSNIKI],
  ['contact:pinterest', network(siPinterest)],
  // Its yellow can't be seen on light paper.
  ['contact:snapchat', { ...network(siSnapchat), color: undefined }],
  ['contact:spotify', network(siSpotify)],
  ['contact:telegram', network(siTelegram)],
  ['contact:threads', network(siThreads)],
  ['contact:tiktok', network(siTiktok)],
  ['contact:tripadvisor', network(siTripadvisor)],
  ['contact:tumblr', network(siTumblr)],
  ['contact:twitter', network(siX, 'X (Twitter)')],
  ['contact:viber', network(siViber)],
  ['contact:vimeo', network(siVimeo)],
  ['contact:vk', network(siVk)],
  ['contact:wechat', network(siWechat)],
  ['contact:whatsapp', network(siWhatsapp)],
  ['contact:xing', network(siXing)],
  ['contact:yelp', network(siYelp)],
  ['contact:youtube', network(siYoutube)],
]);

export function socialNetwork(key: string): SocialNetwork | undefined {
  return NETWORKS.get(key);
}
