const isWeb = new URLSearchParams(location.search).get('course') === 'web';
const modules = courseVideos[isWeb ? 'web' : 'scratch'];
const name = isWeb ? 'HTML и CSS' : 'Scratch';
const byId = id => document.getElementById(id);
const artwork = 'assets/' + (isWeb ? 'web' : 'scratch') + '.png';
byId('course-art').src = artwork;
byId('course-name').textContent = name;
byId('stepik-course').href = 'https://stepik.org/course/' + (isWeb ? '277936' : '277935') + '/info';
const lessons = [];
const rows = [];
modules.forEach((module, index) => {
  if (!module.videos.length) return;
  const details = document.createElement('details');
  const title = document.createElement('summary');
  title.textContent = (index + 1) + '. ' + module.name;
  details.append(title);
  module.videos.forEach(video => {
    const number = lessons.length + 1;
    const link = document.createElement('a');
    link.href = '#video-' + number;
    link.textContent = number + '. ' + video.name;
    details.append(link);
    lessons.push({video, moduleIndex: index, module: 'Модуль ' + (index + 1) + '. ' + module.name});
    rows.push(link);
  });
  byId('modules').append(details);
});
function fallback(parent, video, message) {
  const note = document.createElement('p');
  note.textContent = message;
  const link = document.createElement('a');
  link.href = video.original;
  link.textContent = 'Смотреть на Яндекс Диске ↗';
  parent.append(note, link);
}
function showLesson() {
  const match = /^#video-(\d+)$/.exec(location.hash);
  const number = match ? Number(match[1]) : 1;
  const index = number >= 1 && number <= lessons.length ? number - 1 : 0;
  const {video, module} = lessons[index];
  byId('position').textContent = 'Видео ' + (index + 1) + ' из ' + lessons.length;
  byId('module-name').textContent = module;
  const heading = byId('lesson-title');
  heading.textContent = video.name;
  document.title = video.name + ' — ' + name;
  const frame = byId('player');
  frame.replaceChildren();
  const cover = document.createElement('div');
  cover.className = 'lesson-cover' + (isWeb ? ' web-cover' : '');
  const courseKey = isWeb ? 'web' : 'scratch';
  let poster = 'assets/lessons/' + courseKey + '-' + (index + 1) + '.jpg';
  if (!isWeb && index === 4) poster = 'assets/scratch-02.png';
  if (isWeb && index === 0) poster = 'assets/web-01.png';
  cover.style.backgroundImage = 'url("' + poster + '")';
  frame.append(cover);
  if (video.src) {
    const play = document.createElement('button');
    play.className = 'lesson-play';
    play.title = 'Смотреть видео';
    play.setAttribute('aria-label', 'Смотреть видео «' + video.name + '»');
    cover.append(play);
    play.onclick = () => {
      const player = document.createElement('video');
      player.controls = true;
      player.playsInline = true;
      player.tabIndex = 0;
      player.setAttribute('aria-label', video.name);
      player.addEventListener('error', () => {
        if (!frame.contains(player)) return;
        frame.replaceChildren();
        fallback(frame, video, 'Видео не загрузилось. Откройте запись на Яндекс Диске.');
        frame.querySelector('a').focus();
      }, {once:true});
      player.src = video.src;
      frame.replaceChildren(player);
      player.focus();
      player.play().catch(() => {});
    };
  } else {
    const link = document.createElement('a');
    link.href = video.original;
    link.className = 'lesson-play';
    link.title = 'Смотреть на Яндекс Диске';
    link.setAttribute('aria-label', link.title + ' — ' + video.name);
    cover.append(link);
  }
  rows.forEach((row,i) => {
    if (i === index) {
      row.setAttribute('aria-current','step');
      row.parentElement.open = true;
    } else row.removeAttribute('aria-current');
  });
  byId('prev').disabled = index === 0;
  byId('next').disabled = index === lessons.length - 1;
  byId('prev').onclick = () => { location.hash = 'video-' + index; };
  byId('next').onclick = () => { location.hash = 'video-' + (index + 2); };
}
document.querySelectorAll('a[href="#main"], a[href="#outline"]').forEach(link => {
  link.addEventListener('click', event => {
    event.preventDefault();
    document.querySelector(link.hash).focus();
  });
});
window.addEventListener('hashchange', () => {
  showLesson();
  const heading = byId('lesson-title');
  heading.tabIndex = -1;
  heading.focus();
});
showLesson();
