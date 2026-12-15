export function durationToText(seconds, t) {
    if (isNaN(seconds)) return "-"
    if (seconds < 60) return `${seconds} ${t("s")}`
    var minutes = Math.floor(seconds / 60);
    var resetSeconds = seconds - minutes * 60;
    if (minutes < 60) return `${minutes} ${t("min")} ${resetSeconds} ${t("s")}`
    var hours = Math.floor(seconds / (60 * 60));
    var restMinutes = minutes - hours * 60;
    if (hours < 24) return `${hours} ${t("h")} ${restMinutes} ${t("min")}`
    var days = Math.floor(seconds / (60 * 60 * 24));
    var restHours = hours - days * 24;
    return `${days} ${t(days > 1 ? "days" : "day").toLowerCase()} ${restHours} ${t("h")}`
}

export function getTimestamp(date) {
    let part_date = `${date.getDate()}.${date.getMonth()+1}.${date.getFullYear()}`
    let part_time = `${("0" + date.getHours()).slice(-2)}:${("0" + date.getMinutes()).slice(-2)}`
    return part_date + " " + part_time
}

export function secondsToUserDateString(seconds) {
    if (!seconds) return "-"
    return new Date(seconds * 1000).toLocaleString(navigator.language || "fi-FI")
}

// Axis ticks are formatted on every zoom frame. Reuse the two formatters
// until the browser's preferred language changes.
let tickLocale, dateFormat, timeFormat;
function prepareTickFormats() {
    const locale = navigator.language || "fi-FI";
    if (tickLocale === locale) return;
    dateFormat = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit" });
    timeFormat = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
    tickLocale = locale;
}

export function date2digits(ts) {
    prepareTickFormats();
    return dateFormat.format(ts * 1000);
}

export function time2digits(ts) {
    var d = new Date(ts * 1000);
    if (d.getHours() === 0 && d.getMinutes() === 0) return date2digits(ts);
    prepareTickFormats();
    return timeFormat.format(d).replace(/\s/, "").toLocaleLowerCase();
}
