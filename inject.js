(function () {
  var audio = null;

  function report() {
    if (!audio) return;
    window.postMessage({
      type: 'vmp-time',
      cur: audio.currentTime || 0,
      dur: isFinite(audio.duration) ? audio.duration : 0,
      paused: audio.paused
    }, '*');
  }

  function capture(el) {
    if (audio === el || !el || el.tagName !== 'AUDIO') return;
    audio = el;
    el.addEventListener('timeupdate', report);
    el.addEventListener('durationchange', report);
    el.addEventListener('play', report);
    el.addEventListener('pause', report);
    setInterval(report, 1000);
    report();
  }

  // Catch any audio element created later (VK uses new Audio(), not in DOM).
  var origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    capture(this);
    return origPlay.apply(this, arguments);
  };

  // Also catch one already in the DOM.
  document.addEventListener('DOMContentLoaded', function () {
    var el = document.querySelector('audio');
    if (el) capture(el);
  });

  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || !audio) return;
    if (d.type === 'vmp-seek' && isFinite(d.pct) && isFinite(audio.duration) && audio.duration > 0) {
      audio.currentTime = Math.max(0, Math.min(d.pct, 1)) * audio.duration;
    } else if (d.type === 'vmp-volume') {
      audio.volume = Math.max(0, Math.min(d.val, 1));
    }
  });
})();
