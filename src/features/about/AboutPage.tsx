// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The About page (/about): a short intro to OSMDiffs, with a link to its
// main repository and to the weekly output files. It replaces the About,
// Download and Author sections that the drawer used to have.

import { githubIconDataUri } from '../../lib/icons.ts';

const REPO = 'https://github.com/brawer/osmdiffs';
const OUTPUT_DOCS = 'https://github.com/brawer/osmdiffs/tree/main/docs/outputs';

export default function AboutPage() {
  return (
    <div className="about">
      <h2 className="detail__title">About OSMDiffs</h2>
      <p className="about__lead">
        OSMDiffs compares the shops, restaurants, transit stops and other places that AllThePlaces collects from
        official websites with OpenStreetMap, to find places that OpenStreetMap is missing or has out of date.
      </p>
      <p className="about__text">
        Every week, it matches both sources and turns the differences into suggested edits. This map shows them, so
        that mappers can check each one and make it in OpenStreetMap.
      </p>
      <a href={REPO} target="_blank" rel="noreferrer" className="about__repo">
        <img src={githubIconDataUri()} alt="" width="20" height="20" />
        <span>
          <span className="about__repo-name">brawer/osmdiffs</span>
          <span className="about__repo-note">Code, documentation and issues</span>
        </span>
      </a>
      <p className="about__text">
        The weekly output files are free to download.{' '}
        <a href={OUTPUT_DOCS} target="_blank" rel="noreferrer">
          What is in them, and how to read them
        </a>
      </p>
    </div>
  );
}
