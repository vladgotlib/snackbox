(() => {
  'use strict';

  // Anyone can read this key in the page, so it has to be locked to this site's address in the
  // Google Cloud console. It needs three APIs: Maps JavaScript, Geocoding, Street View Static.
  const GOOGLE_KEY = 'AIzaSyA5X_p8mPvn6QPesFJeGC0dY-9GPDmihL4';

  const PHOTOS = 24;
  const EXTRAS = 6; // of the 24, how many can be downtown and sights
  const MOST_SIGHTS_IN_TOWN = 4; // the rest of the extras are streets in the center

  // === Working it out ===

  const MILES_PER_DEGREE = 69;
  const toRadians = (degrees) => degrees * Math.PI / 180;
  const wrapLng = (lng) => ((lng + 540) % 360) - 180;

  const milesBetween = (a, b) => {
    const north = (b.lat - a.lat) * MILES_PER_DEGREE;
    const east = wrapLng(b.lng - a.lng) * MILES_PER_DEGREE * Math.cos(toRadians((a.lat + b.lat) / 2));
    return Math.hypot(north, east);
  };

  // A box across the date line has its west edge east of its east edge.
  const lngSpan = ({ west, east }) => (east - west + 360) % 360;

  const longestSide = (box) => Math.max(
    (box.north - box.south) * MILES_PER_DEGREE,
    lngSpan(box) * MILES_PER_DEGREE * Math.cos(toRadians((box.north + box.south) / 2)),
  );

  const TOWN_TYPES = ['locality', 'postal_town', 'administrative_area_level_3'];
  const REGION_TYPES = ['political', 'country', 'postal_code', 'colloquial_area', ...TOWN_TYPES];
  const STATE_TYPES = ['country', 'administrative_area_level_1'];

  // Which ground to cover: Google's whole box around a place, or a circle around its center.
  const areaOf = ({ types, center, bounds, viewport }, within) => {
    const is = (list) => types.some((type) => list.includes(type));
    const isState = is(STATE_TYPES);
    const limit = isState ? 50 : 120;
    // Tokyo's full box takes in islands 600 miles away. Its viewport is the city.
    const box = longestSide(bounds) > limit ? viewport : bounds;
    const size = longestSide(box);

    const isRegion = is(REGION_TYPES) || types.some((type) => type.startsWith('administrative_area'));
    const kind = is(TOWN_TYPES) || isState ? 'town' : isRegion ? 'area' : 'spot';
    const radius = within ?? (kind === 'spot' || size < 1 ? 0.5 : null);
    return { kind, center, tooBig: size > limit, radius, bounds: radius ? null : box, size: radius ? radius * 2 : size };
  };

  const pointIn = ({ center, radius, bounds }, random = Math.random) => {
    if (bounds) {
      return {
        lat: bounds.south + (bounds.north - bounds.south) * random(),
        lng: wrapLng(bounds.west + lngSpan(bounds) * random()),
      };
    }
    const angle = random() * 2 * Math.PI;
    const miles = radius * Math.sqrt(random()); // the square root keeps the middle from getting more than its share
    const lat = center.lat + miles * Math.cos(angle) / MILES_PER_DEGREE;
    return { lat, lng: wrapLng(center.lng + miles * Math.sin(angle) / (MILES_PER_DEGREE * Math.cos(toRadians(lat)))) };
  };

  const shuffled = (list, random) => {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  // Picks at random, so busy street grids get their share, but never lets two photos sit side by side.
  const spread = (spots, count, random = Math.random) => {
    if (!spots.length) return [];
    const lats = spots.map(({ lat }) => lat);
    const farthest = Math.max(...spots.map((spot) => milesBetween(spots[0], spot)));
    const tall = (Math.max(...lats) - Math.min(...lats)) * MILES_PER_DEGREE;
    const order = shuffled(spots, random);
    const picked = [];

    const pickApart = (gap) => {
      for (const spot of order) {
        if (picked.length === count) return;
        if (picked.every((other) => milesBetween(other, spot) >= gap)) picked.push(spot);
      }
    };
    const SAME_SPOT = 0.02; // about 100 feet
    for (let gap = 0.3 * Math.sqrt(Math.max(tall, farthest) ** 2 / count); gap > SAME_SPOT; gap *= 0.7) pickApart(gap);
    pickApart(SAME_SPOT);
    return picked;
  };

  // Numbers the photos the way you'd drive them: always on to the nearest one left.
  const asRoute = (spots, start) => {
    const left = [...spots];
    const route = [];
    let here = start;
    while (left.length) {
      const nearest = left.reduce((best, spot) => (milesBetween(here, spot) < milesBetween(here, best) ? spot : best));
      left.splice(left.indexOf(nearest), 1);
      route.push(nearest);
      here = nearest;
    }
    return route;
  };

  const bearing = (from, to) => {
    const [lat1, lat2, across] = [from.lat, to.lat, to.lng - from.lng].map(toRadians);
    const east = Math.sin(across) * Math.cos(lat2);
    const north = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(across);
    return (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
  };

  // The way the road runs, as close as possible to the way the camera car was facing.
  const roadHeading = (links, carHeading) => {
    const turn = (heading) => Math.abs(wrapLng(heading - carHeading));
    const ways = (links ?? []).map(({ heading }) => heading).filter(Number.isFinite);
    return ways.sort((a, b) => turn(a) - turn(b))[0] ?? carHeading;
  };

  // "2004 S 2nd St" → "S 2nd St". Where Google has no street it gives just the town, so ask the road's own name.
  const streetName = ({ location, links }) => {
    const { shortDescription = '', description = '' } = location ?? {};
    const isJustTown = !shortDescription || shortDescription === description;
    const name = isJustTown ? links?.find((link) => link?.description)?.description : shortDescription;
    return name?.replace(/^\d+[A-Za-z]?(-\d+)?\s+/, '') || 'Unnamed road';
  };

  // Wikipedia's nearby pages include radio stations, schools and battles. Keep what you could go and look at.
  const WORTH_SEEING = /\b(museum|capitol|cathedral|basilica|church|mosque|temple|synagogue|palace|castle|fort|fortress|monument|memorial|statue|sculpture|arch|bridge|tower|skyscraper|lighthouse|square|plaza|park|garden|gardens|zoo|aquarium|theater|theatre|opera|concert hall|music venue|market|hotel|mansion|historic|courthouse|city hall|town hall|landmark|mausoleum|pier|boardwalk|beach|amusement park|library)\b/i;
  const SPORTS_VENUE = /\b(stadium|arena|ballpark)\b/i;
  const NOT_THERE = /\b(former|bygone|defunct|demolished|destroyed|unbuilt|proposed|cancell?ed|shooting|battle|attack|festival|school|floor|room|wing|collection|organi[sz]ation|company|system|agency|team)\b/i;
  const NOT_A_SIGHT = /\b(shooting|battle|attack|festival|school district)\b/i;
  const NOT_A_PLACE = ['city', 'adm1st', 'adm2nd', 'adm3rd', 'country', 'event', 'railwaystation', 'edu'];

  // Best known first, but a mile from the center costs a sight four places, and a sports venue starts six behind.
  const pickSights = (pages, center) => (pages ?? [])
    .toSorted((a, b) => a.index - b.index)
    .filter(({ title, description = '', coordinates }) => {
      const spot = coordinates?.[0];
      return spot && !NOT_A_PLACE.includes(spot.type)
        && (WORTH_SEEING.test(description) || SPORTS_VENUE.test(description))
        && !NOT_THERE.test(description) && !NOT_A_SIGHT.test(title);
    })
    .map(({ title, description, coordinates: [{ lat, lon }] }, rank) => {
      const sight = { name: title.replace(/\s*\(.*\)$/, ''), lat, lng: lon };
      const behind = rank + 4 * milesBetween(center, sight) + (SPORTS_VENUE.test(description) ? 6 : 0);
      return { sight, behind };
    })
    .sort((a, b) => a.behind - b.behind)
    .map(({ sight }) => sight);

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const monthYear = (date) => {
    const [year, month] = (date ?? '').split('-');
    if (!year) return 'No date';
    return month ? `${MONTHS[month - 1]} ${year}` : year;
  };

  const yearsLine = (dates) => {
    const years = dates.filter(Boolean).map((date) => date.slice(0, 4)).sort();
    if (!years.length) return '';
    return years[0] === years.at(-1) ? years[0] : `${years[0]} to ${years.at(-1)}`;
  };

  const emptyLine = (share) => {
    const percent = Math.min(95, Math.round(share * 20) * 5);
    return percent < 10 ? '' : `About ${percent}% of this area has no street photos nearby.`;
  };

  // === Google and Wikipedia ===

  // An error whose message is written for the person using the page.
  class Trouble extends Error {}

  const NO_ANSWER = 'Google didn’t answer. Check your connection and try again.';
  const REFUSED = 'Google turned down this page’s key, so there are no photos to show.';
  const RAN_OUT = 'Google stopped sending photos. The free ones have probably run out for today, so try again tomorrow.';

  let refuse;
  const refused = new Promise((_, reject) => { refuse = () => reject(new Trouble(REFUSED)); });
  refused.catch(() => {}); // it can happen while nothing is waiting on it
  window.gm_authFailure = () => refuse(); // Google calls this by name when it rejects the key

  const answered = (promise, seconds = 15) => Promise.race([
    promise,
    refused,
    new Promise((_, reject) => { setTimeout(() => reject(new Trouble(NO_ANSWER)), seconds * 1000); }),
  ]);

  let googleMaps;
  const loadGoogle = () => {
    googleMaps ??= new Promise((resolve, reject) => {
      window.neighborhoodClueReady = () => resolve(window.google.maps);
      const script = document.createElement('script');
      script.src = `https://maps.googleapis.com/maps/api/js?key=${GOOGLE_KEY}&v=weekly&loading=async&callback=neighborhoodClueReady`;
      script.onerror = () => {
        googleMaps = undefined; // so the next search tries again
        script.remove();
        reject(new Trouble(NO_ANSWER));
      };
      document.head.append(script);
    });
    return googleMaps;
  };

  const findPlace = async (maps, query) => {
    const { Geocoder } = await maps.importLibrary('geocoding');
    try {
      const { results: [found] } = await new Geocoder().geocode({ address: query });
      const { types, geometry, formatted_address: address, address_components: parts } = found;
      const isRegion = types.includes('political') || types.includes('postal_code');
      return {
        types,
        address,
        name: isRegion ? parts[0].long_name : address.split(',')[0],
        town: types.includes('locality') ? parts[0].long_name : null,
        center: geometry.location.toJSON(),
        viewport: geometry.viewport.toJSON(),
        bounds: (geometry.bounds ?? geometry.viewport).toJSON(),
      };
    } catch (error) {
      const messages = {
        ZERO_RESULTS: `Google couldn’t find “${query}”. Check the spelling, or add a state or country.`,
        OVER_QUERY_LIMIT: RAN_OUT,
        REQUEST_DENIED: REFUSED,
      };
      throw new Trouble(messages[error.code] ?? NO_ANSWER);
    }
  };

  // The nearest street photo to a point, null when there is none, undefined when Google didn't say.
  const lookAround = async (camera, point, meters) => {
    try {
      const { data } = await camera.getPanorama({
        location: point, radius: meters, sources: ['google', 'outdoor'], preference: 'nearest',
      });
      const { lat, lng } = data.location.latLng.toJSON();
      return {
        lat,
        lng,
        pano: data.location.pano,
        date: data.imageDate,
        filedUnder: data.location.description ?? '',
        label: streetName(data),
        heading: roadHeading(data.links, data.tiles.centerHeading) - 28, // along the road, turned toward the far side
        pitch: 4,
        fov: 85,
      };
    } catch (error) {
      return error.code === 'ZERO_RESULTS' ? null : undefined;
    }
  };

  // Drops pins at random and keeps the ones that land by a street, which gives every street the same chance.
  const findStreets = async (camera, area, count, seen, town = null) => {
    const found = new Map();
    const isHere = ({ filedUnder }) => !town || filedUnder.includes(town);
    let asked = 0;
    let empty = 0;

    for (const meters of [60, 60, 400]) {
      const looks = await Promise.all(Array.from({ length: 120 }, () => lookAround(camera, pointIn(area), meters)));
      const answers = looks.filter((look) => look !== undefined);
      if (!answers.length) throw new Trouble(NO_ANSWER);
      if (meters === 60) {
        asked += answers.length;
        empty += answers.filter((look) => !look).length;
      }
      for (const look of answers) {
        if (look && !seen.has(look.pano)) found.set(look.pano, look);
      }
      if ([...found.values()].filter(isHere).length >= count * 2) break;
    }

    const all = [...found.values()];
    const here = all.filter(isHere);
    return { streets: here.length >= count ? here : all, emptyShare: empty / asked };
  };

  const askWikipedia = async ({ center, size, kind }) => {
    const miles = Math.min(kind === 'town' ? 3 : 5, Math.max(0.5, size / 2));
    const query = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      origin: '*',
      generator: 'search',
      gsrsearch: `nearcoord:${Math.round(miles * 1609)}m,${center.lat},${center.lng}`,
      gsrsort: 'incoming_links_desc', // the best known first
      gsrlimit: '50',
      prop: 'coordinates|description',
      coprop: 'type',
      colimit: 'max',
    });
    try {
      const response = await fetch(`https://en.wikipedia.org/w/api.php?${query}`, { signal: AbortSignal.timeout(6000) });
      const { query: found } = await response.json();
      return pickSights(found?.pages, center);
    } catch {
      return []; // the sights are a bonus: without them the roll is all streets
    }
  };

  const findSights = async (camera, area, seen) => {
    const sights = (await askWikipedia(area)).slice(0, 20);
    // Some sights stand well back from the road, so look farther if there's nothing close.
    const looks = await Promise.all(sights.map(
      async (sight) => await lookAround(camera, sight, 150) ?? lookAround(camera, sight, 350),
    ));
    const photos = [];
    for (const [index, look] of looks.entries()) {
      const isNew = look && !seen.has(look.pano) && photos.every((other) => milesBetween(other, look) > 0.04);
      if (!isNew) continue;
      photos.push({ ...look, label: sights[index].name, heading: bearing(look, sights[index]), pitch: 8 });
    }
    return photos;
  };

  const shootRoll = async (query, within, seen) => {
    const maps = await answered(loadGoogle());
    const place = await answered(findPlace(maps, query));
    const area = areaOf(place, within);
    if (area.tooBig) {
      throw new Trouble(`${place.name} is too big for one roll. Try a city, a neighborhood or a zip code in it.`);
    }

    const { StreetViewService } = await answered(maps.importLibrary('streetView'));
    const camera = new StreetViewService();
    const isTown = area.kind === 'town';
    const [{ streets, emptyShare }, sights] = await answered(Promise.all([
      findStreets(camera, area, PHOTOS, seen, area.bounds && place.town),
      findSights(camera, area, seen),
    ]), 30);

    const extras = sights.slice(0, isTown ? MOST_SIGHTS_IN_TOWN : EXTRAS);
    if (isTown) {
      const middle = { center: place.center, radius: 0.5, bounds: null };
      const taken = new Set([...seen, ...extras.map(({ pano }) => pano)]);
      const downtown = await answered(findStreets(camera, middle, EXTRAS, taken));
      extras.push(...spread(downtown.streets, EXTRAS - extras.length));
    }

    const isExtra = new Set(extras.map(({ pano }) => pano));
    const driving = spread(streets.filter(({ pano }) => !isExtra.has(pano)), PHOTOS - extras.length);
    if (!driving.length && !extras.length) {
      throw new Trouble(seen.size
        ? `That’s every street photo Google has of ${place.name}.`
        : `Google has no street photos of ${place.name}. Try a wider area, or somewhere nearby.`);
    }

    const extrasTitle = isTown ? (sights.length ? 'Downtown and sights' : 'Downtown') : 'Sights nearby';
    return {
      place,
      area,
      emptyShare,
      photos: [
        ...asRoute(driving, place.center).map((photo) => ({ ...photo, group: `Driving around ${place.name}` })),
        ...extras.map((photo) => ({ ...photo, group: extrasTitle, isExtra: true })),
      ],
    };
  };

  const photoUrl = ({ pano, heading, pitch, fov }) => `https://maps.googleapis.com/maps/api/streetview?${new URLSearchParams({
    size: '640x427', pano, heading: Math.round((heading + 360) % 360), pitch, fov, return_error_code: true, key: GOOGLE_KEY,
  })}`;

  const walkUrl = ({ pano, lat, lng, heading, pitch }) => `https://www.google.com/maps/@?${new URLSearchParams({
    api: 1, map_action: 'pano', pano, viewpoint: `${lat},${lng}`, heading: Math.round(wrapLng(heading)), pitch,
  })}`;

  // === Page ===

  const $ = (id) => document.getElementById(id);
  const table = $('table');
  const film = $('film');
  const input = $('place');
  const withinSelect = $('within');
  const status = $('status');
  const viewer = $('viewer');

  const wide = matchMedia('(min-width: 1080px)');
  const medium = matchMedia('(min-width: 620px)');
  const framesPerStrip = () => (wide.matches ? 6 : medium.matches ? 3 : 2);

  const make = (tag, className, text = '') => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  };

  const rolls = new Map(); // finished rolls by search, so Back and Forward don't buy their photos again
  const seenByPlace = new Map(); // photos already shown, so a new roll is really new
  let current = null; // the search on the table: { query, within }
  let shown = []; // what's on the film now: { title, frames }
  let photos = [];
  let latest = 0; // the newest search wins if two overlap

  // --- Film ---

  const layFilm = () => {
    const perStrip = framesPerStrip();
    film.replaceChildren(...shown.map(({ title, frames, isExtra }) => {
      const roll = make('section', `roll${isExtra ? ' roll--extra' : ''}`);
      if (title) roll.append(make('h2', 'tape', title));
      for (let start = 0; start < frames.length; start += perStrip) {
        const strip = make('div', 'strip');
        strip.append(...frames.slice(start, start + perStrip));
        roll.append(strip);
      }
      return roll;
    }));
  };

  const blankFrames = () => Array.from({ length: PHOTOS }, (_, index) => {
    const frame = make('div', 'frame frame--blank');
    frame.append(make('span', 'frame__photo'), make('span', 'frame__edge', index + 1));
    frame.setAttribute('aria-hidden', 'true');
    return frame;
  });

  const makeFrame = (photo, index) => {
    const frame = make('button', 'frame');
    frame.type = 'button';
    frame.setAttribute('aria-label', `Photo ${index + 1}: ${photo.label}, ${monthYear(photo.date)}`);

    const picture = make('span', 'frame__photo');
    const image = new Image(640, 427);
    image.alt = '';
    image.addEventListener('load', () => frame.classList.add('is-developed'));
    image.addEventListener('error', () => {
      frame.classList.add('is-missing');
      frame.disabled = true;
      picture.replaceChildren('Google didn’t send this one');
      if (photos[index] !== photo || film.querySelectorAll('.is-missing').length < photos.length) return;
      rolls.delete(keyOf(current)); // none came, so the next try starts over
      seenByPlace.delete(keyOf(current));
      showTrouble(RAN_OUT);
    });
    image.src = photoUrl(photo);
    picture.append(image);

    const edge = make('span', 'frame__edge');
    edge.append(make('b', '', index + 1), make('span', 'frame__street', photo.label), make('span', 'frame__date', photo.isExtra ? yearsLine([photo.date]) : monthYear(photo.date)));
    frame.append(picture, edge);

    frame.addEventListener('click', () => openViewer(index));
    for (const type of ['pointerenter', 'focus']) frame.addEventListener(type, () => point(index));
    for (const type of ['pointerleave', 'blur']) frame.addEventListener(type, () => point(null));
    return frame;
  };

  // --- Map ---

  let map = null;
  let dots = [];

  const drawMap = async () => {
    const maps = await loadGoogle();
    const { Map: GoogleMap, OverlayView } = await maps.importLibrary('maps');
    const { LatLngBounds } = await maps.importLibrary('core');

    map ??= new GoogleMap($('map'), {
      center: photos[0],
      zoom: 12,
      disableDefaultUI: true,
      zoomControl: true,
      gestureHandling: 'cooperative',
      clickableIcons: false,
      styles: [
        { stylers: [{ saturation: -70 }, { lightness: 15 }] },
        { featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] },
        { featureType: 'transit', stylers: [{ visibility: 'off' }] },
      ],
    });

    const addDot = (photo, index) => {
      const button = make('button', `dot${photo.isExtra ? ' dot--extra' : ''}`, index + 1);
      button.type = 'button';
      button.setAttribute('aria-label', `Photo ${index + 1}: ${photo.label}`);
      button.addEventListener('click', () => openViewer(index));
      button.addEventListener('pointerenter', () => point(index));
      button.addEventListener('pointerleave', () => point(null));

      const overlay = new OverlayView();
      overlay.onAdd = () => {
        overlay.getPanes().overlayMouseTarget.append(button);
        OverlayView.preventMapHitsFrom(button);
      };
      overlay.draw = () => {
        const { x, y } = overlay.getProjection().fromLatLngToDivPixel(new maps.LatLng(photo));
        button.style.translate = `${x}px ${y}px`;
      };
      overlay.onRemove = () => button.remove();
      overlay.setMap(map);
      return { overlay, button };
    };

    for (const { overlay } of dots) overlay.setMap(null);
    dots = photos.map(addDot);

    const bounds = new LatLngBounds();
    for (const photo of photos) bounds.extend(photo);
    map.fitBounds(bounds, { top: 22, bottom: 30, left: 22, right: 46 }); // clear of Google's buttons
  };

  // Lights up a photo and its dot together.
  const point = (index) => {
    for (const [i, frame] of shown.flatMap(({ frames }) => frames).entries()) frame.classList.toggle('is-lit', i === index);
    for (const [i, { button }] of dots.entries()) button.classList.toggle('is-lit', i === index);
  };

  // --- Viewer ---

  let open = 0;

  const showInViewer = (index) => {
    open = (index + photos.length) % photos.length;
    const photo = photos[open];
    $('viewer-photo').src = photoUrl(photo);
    $('viewer-number').textContent = open + 1;
    $('viewer-title').textContent = photo.label;
    $('viewer-date').textContent = monthYear(photo.date);
    $('viewer-walk').href = walkUrl(photo);
    point(open);
  };

  const openViewer = (index) => {
    showInViewer(index);
    viewer.showModal();
  };

  $('viewer-back').addEventListener('click', () => showInViewer(open - 1));
  $('viewer-next').addEventListener('click', () => showInViewer(open + 1));
  $('viewer-close').addEventListener('click', () => viewer.close());
  viewer.addEventListener('click', (event) => {
    if (event.target === viewer) viewer.close(); // the dark around the photo
  });
  viewer.addEventListener('keydown', ({ key }) => {
    if (key === 'ArrowLeft') showInViewer(open - 1);
    if (key === 'ArrowRight') showInViewer(open + 1);
  });
  viewer.addEventListener('close', () => {
    point(null);
    shown.flatMap(({ frames }) => frames)[open]?.focus();
  });

  // --- What's on the table ---

  const clearTable = (state) => {
    table.dataset.state = state;
    photos = [];
    $('found').hidden = true;
    $('where').hidden = true;
    shown = [{ title: '', frames: blankFrames() }];
    layFilm();
  };

  const note = (text, examples = []) => {
    const card = make('div', 'note');
    card.append(make('p', '', text));
    for (const example of examples) {
      const button = make('button', 'note__example', example);
      button.type = 'button';
      button.addEventListener('click', () => search(example));
      card.append(button);
    }
    film.append(card);
  };

  const showTrouble = (message) => {
    clearTable('trouble');
    note(message);
    status.textContent = message;
  };

  const showStart = () => {
    current = null;
    document.title = 'Neighborhood Clue — Snackbox';
    clearTable('empty');
    note('See what a place really looks like from the street. Try one of these:', ['Marfa, Texas', '11215', 'Shibuya, Tokyo']);
    status.textContent = '';
  };

  const showRoll = (roll) => {
    const { place, area, emptyShare } = roll;
    photos = roll.photos;
    table.dataset.state = 'ready';
    document.title = `${place.name} — Neighborhood Clue`;

    const frames = roll.frames ??= photos.map(makeFrame); // kept, so coming back doesn't fetch the photos again
    shown = [...new Set(photos.map(({ group }) => group))].map((title) => ({
      title,
      frames: frames.filter((_, index) => photos[index].group === title),
      isExtra: photos.find(({ group }) => group === title).isExtra,
    }));
    layFilm();

    $('found-place').textContent = place.address;
    $('found-years').textContent = `Taken ${yearsLine(photos.map(({ date }) => date)) || 'at an unknown date'}`;
    $('empty-land').textContent = emptyLine(emptyShare);
    $('found').hidden = false;
    $('where').hidden = false;
    withinSelect.value = area.radius ?? '';
    status.textContent = `${photos.length} photos of ${place.name}`;
    drawMap().catch(() => { $('where').hidden = true; }); // the photos are fine without it
  };

  // --- Searching ---

  const keyOf = ({ query, within }) => `${query.toLowerCase()}|${within ?? ''}`;

  const run = async (wanted, { fresh = false } = {}) => {
    const mine = ++latest;
    current = wanted;
    input.value = wanted.query;
    withinSelect.value = wanted.within ?? '';
    const key = keyOf(wanted);
    if (!fresh && rolls.has(key)) {
      showRoll(rolls.get(key));
      return;
    }

    clearTable('loading');
    status.textContent = `Looking around ${wanted.query}…`;
    const seen = seenByPlace.get(key) ?? new Set();
    try {
      const roll = await shootRoll(wanted.query, wanted.within, seen);
      if (mine !== latest) return;
      for (const { pano } of roll.photos) seen.add(pano);
      seenByPlace.set(key, seen);
      rolls.set(key, roll);
      showRoll(roll);
    } catch (error) {
      if (mine !== latest) return;
      if (!(error instanceof Trouble)) console.error(error);
      showTrouble(error instanceof Trouble ? error.message : NO_ANSWER);
    }
  };

  const search = (text, within = null) => {
    const query = text.trim().replace(/\s+/g, ' ');
    if (!query) return;
    const params = new URLSearchParams({ q: query, ...(within && { within }) });
    history.pushState(null, '', `?${params}`);
    run({ query, within });
  };

  const chosenWithin = () => Number(withinSelect.value) || null;

  $('search').addEventListener('submit', (event) => {
    event.preventDefault();
    input.blur(); // puts the phone keyboard away
    if (!current) search(input.value, chosenWithin());
    // A distance picked for one place doesn't carry over to the next.
    else if (input.value.trim() !== current.query) search(input.value);
    else if (table.dataset.state === 'trouble') run(current);
  });

  withinSelect.addEventListener('change', () => {
    if (current && input.value.trim() === current.query) search(current.query, chosenWithin());
  });

  $('again').addEventListener('click', () => run(current, { fresh: true }));

  const readAddress = () => {
    const params = new URLSearchParams(location.search);
    const query = params.get('q')?.trim().slice(0, 200);
    const within = Number(params.get('within'));
    const isOffered = [...withinSelect.options].some(({ value }) => value && Number(value) === within);
    if (query) run({ query, within: isOffered ? within : null });
    else showStart();
  };

  addEventListener('popstate', () => {
    viewer.close();
    latest++; // drop any search still under way
    readAddress();
  });

  for (const size of [wide, medium]) size.addEventListener('change', () => {
    const cards = film.querySelectorAll('.note');
    layFilm();
    film.append(...cards);
  });

  readAddress();
})();
