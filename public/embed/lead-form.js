/*
 * LeadPilot AI website form: sizes the form's frame to the form.
 * Paste with the iframe from Settings -> Website form. It only listens for
 * height messages from frames this script's server serves, and changes
 * nothing else on the page.
 */
(function () {
  if (window.__leadpilotFormEmbed) return;
  window.__leadpilotFormEmbed = true;
  var script = document.currentScript;
  var origin = script && script.src ? new URL(script.src).origin : null;
  if (!origin) return;
  window.addEventListener("message", function (event) {
    var data = event.data;
    if (event.origin !== origin || !data || data.type !== "leadpilot:form-height") return;
    var height = Math.min(Math.max(Number(data.height) || 0, 200), 4000);
    var frames = document.getElementsByTagName("iframe");
    for (var i = 0; i < frames.length; i++) {
      if (frames[i].contentWindow === event.source) frames[i].style.height = height + "px";
    }
  });
})();
