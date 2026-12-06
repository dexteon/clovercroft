// Visit counts through GA4, the same property the other CyberAutomations sites use.
// Skipped when the browser sends Do Not Track or Global Privacy Control.
// No advertising features. Query strings are never sent (a ?for= link carries a name).
// Loaded with defer from index.html and never blocks or breaks the game.
(function () {
  try {
    var GA_ID = "G-B05MJW13C2";
    var optedOut =
      navigator.doNotTrack === "1" ||
      window.doNotTrack === "1" ||
      navigator.msDoNotTrack === "1" ||
      navigator.globalPrivacyControl === true;
    if (optedOut) return;

    window.dataLayer = window.dataLayer || [];
    function gtag() {
      window.dataLayer.push(arguments);
    }
    window.gtag = window.gtag || gtag;
    gtag("js", new Date());
    gtag("set", "allow_google_signals", false);
    gtag("set", "allow_ad_personalization_signals", false);
    gtag("config", GA_ID, {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      page_location: location.origin + location.pathname,
      page_referrer: "",
    });

    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + GA_ID;
    document.head.appendChild(s);
  } catch (e) {
    /* never break the game */
  }
})();
