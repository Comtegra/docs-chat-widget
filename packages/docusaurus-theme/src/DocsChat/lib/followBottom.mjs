// @ts-check
const NEAR_BOTTOM_PX = 80;

/**
 * Czy po zdarzeniu `scroll` panel ma dalej iść za odpowiedzią. Puszcza każdy ruch w górę, wraca zjazd w okolice
 * dołu. Sama odległość od dołu nie wystarcza: między przewinięciem a jego zdarzeniem mógł dojść nowy tekst.
 * @param {boolean} following   dotychczasowa decyzja
 * @param {number} previousTop  `scrollTop` z poprzedniego zdarzenia albo naszego przewinięcia
 * @param {{ scrollTop: number, scrollHeight: number, clientHeight: number }} node
 */
export function followsBottom(following, previousTop, { scrollTop, scrollHeight, clientHeight }) {
  const distance = scrollHeight - scrollTop - clientHeight;
  if (scrollTop < previousTop) return distance <= 1; // na samym dole = treść się skróciła, nie ruch czytelnika
  return following || (scrollTop > previousTop && distance < NEAR_BOTTOM_PX);
}
