/* Локальные иконки сервисов. Никаких сетевых favicon-запросов. */
(function () {
  'use strict';

  const ROOT = 'assets/icons/';

  const DEFS = {
    telegram: { file: 'telegram.svg', aliases: ['telegram', 'телеграм', 'телега', 'tg', 't.me'] },
    steam: { file: 'steam.svg', aliases: ['steam', 'стим', 'steamcommunity'] },
    epicgames: { file: 'epicgames.svg', aliases: ['epic', 'epic games', 'epicgames', 'эпик', 'unreal'] },
    vk: { file: 'vk.svg', aliases: ['vk', 'vkontakte', 'вконтакте', 'вк'] },
    google: { file: 'google.svg', aliases: ['google', 'gmail', 'гугл', 'google account', 'google mail', 'gmail.com'] },
    github: { file: 'github.svg', aliases: ['github', 'гитхаб', 'gh'] },
    discord: { file: 'discord.svg', aliases: ['discord', 'дискорд'] },
    youtube: { file: 'youtube.svg', aliases: ['youtube', 'ютуб', 'youtu.be'] },
    x: { file: 'x.svg', aliases: ['x', 'twitter', 'твиттер', 'x.com'] },
    instagram: { file: 'instagram.svg', aliases: ['instagram', 'инстаграм', 'insta'] },
    facebook: { file: 'facebook.svg', aliases: ['facebook', 'фейсбук', 'fb'] },
    apple: { file: 'apple.svg', aliases: ['apple', 'icloud', 'apple id', 'эпл'] },
    microsoft: { file: 'microsoft.svg', aliases: ['microsoft', 'outlook', 'hotmail', 'microsoft 365', 'office 365', 'xbox', 'microsoft account', 'майкрософт'] },
    netflix: { file: 'netflix.svg', aliases: ['netflix', 'нетфликс'] },
    spotify: { file: 'spotify.svg', aliases: ['spotify', 'спотифай'] },
    twitch: { file: 'twitch.svg', aliases: ['twitch', 'твич'] },
    dropbox: { file: 'dropbox.svg', aliases: ['dropbox', 'дропбокс'] },
    notion: { file: 'notion.svg', aliases: ['notion', 'ноушен'] },
    figma: { file: 'figma.svg', aliases: ['figma', 'фигма'] },
    slack: { file: 'slack.svg', aliases: ['slack', 'слак'] },
    whatsapp: { file: 'whatsapp.svg', aliases: ['whatsapp', 'ватсап', 'вотсап'] },
    amazon: { file: 'amazon.svg', aliases: ['amazon', 'амазон', 'aws'] },
    paypal: { file: 'paypal.svg', aliases: ['paypal', 'пейпал'] },
    reddit: { file: 'reddit.svg', aliases: ['reddit', 'реддит'] },
    pinterest: { file: 'pinterest.svg', aliases: ['pinterest', 'пинтерест'] },
    tiktok: { file: 'tiktok.svg', aliases: ['tiktok', 'тикток', 'tik tok'] },
    linkedin: { file: 'linkedin.svg', aliases: ['linkedin', 'линкедин'] },
    zoom: { file: 'zoom.svg', aliases: ['zoom', 'зум'] },
    yandex: { file: 'yandex.svg', aliases: ['yandex', 'яндекс', 'yandex mail', 'яндекс почта'] },
    protonmail: { file: 'protonmail.svg', aliases: ['proton', 'protonmail', 'proton mail', 'протон'] },
    one_password: { file: '1password.svg', aliases: ['1password', 'one password', '1password.com'] },
    bitwarden: { file: 'bitwarden.svg', aliases: ['bitwarden', 'битварден'] },
    signal: { file: 'signal.svg', aliases: ['signal', 'сигнал'] },
    viber: { file: 'viber.svg', aliases: ['viber', 'вайбер'] },
    odnoklassniki: { file: 'odnoklassniki.svg', aliases: ['ok', 'odnoklassniki', 'одноклассники', 'ok.ru'] },
    gitlab: { file: 'gitlab.svg', aliases: ['gitlab', 'гитлаб'] },
    jira: { file: 'jira.svg', aliases: ['jira', 'джира'] },
    trello: { file: 'trello.svg', aliases: ['trello', 'трелло'] },
    docker: { file: 'docker.svg', aliases: ['docker', 'докер'] },
    cloudflare: { file: 'cloudflare.svg', aliases: ['cloudflare', 'клаудфлер'] },
    habr: { file: 'habr.svg', aliases: ['habr', 'хабр', 'habrahabr'] },
    skype: { file: 'skype.svg', aliases: ['skype', 'скайп'] },
    opera: { file: 'opera.svg', aliases: ['opera', 'опера'] },
    brave: { file: 'brave.svg', aliases: ['brave', 'брейв'] },
    mozilla: { file: 'mozilla.svg', aliases: ['mozilla', 'firefox', 'фаерфокс', 'мозила'] },
    npm: { file: 'npm.svg', aliases: ['npm'] },
  };

  const SHORT = new Set(['x', 'tg', 'vk', 'ok', 'fb', 'gh']);

  function normalize(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .trim();
  }

  function match(value) {
    const raw = normalize(value);
    if (!raw) return null;

    for (const [slug, def] of Object.entries(DEFS)) {
      for (const alias of def.aliases) {
        if (SHORT.has(alias)) {
          if (
            raw === alias ||
            raw.startsWith(alias + '.') ||
            raw.startsWith(alias + '/') ||
            raw.split(/[^a-zа-яё0-9]+/).includes(alias)
          ) {
            return { slug, url: ROOT + def.file };
          }
          continue;
        }
        if (raw === alias || raw.includes(alias)) {
          return { slug, url: ROOT + def.file };
        }
      }
    }
    return null;
  }

  window.VaultIcons = { match, defs: DEFS };
})();
