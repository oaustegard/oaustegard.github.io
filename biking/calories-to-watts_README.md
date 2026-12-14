# Calories to Watts

Estimates a ride's average power from the calories and moving time Strava shows. It is meant for rides where the rider has hidden power: Strava lets riders hide power and heart rate, but not calories.

**[Live](https://austegard.com/biking/calories-to-watts.html)** | **[Source](https://github.com/oaustegard/oaustegard.github.io/blob/main/biking/calories-to-watts.html)**

## Formula and multipliers

Calories on a ride with power are computed from the mechanical work, so

    average watts = multiplier × calories per minute of moving time

Strava shows the calorie figure that the uploading app or device sends, and calculates its own only when none is sent. Each source assumes its own efficiency, so the multiplier depends on the source:

| Calories written by | W per kcal/min | Evidence |
|---|---|---|
| Zwift | 17.5 | 19 rides, range 17.3–17.8 (25% gross efficiency) |
| Rouvy | 17.5 | 9 rides, range 17.4–17.6 |
| Wahoo ELEMNT with a power meter | 16.9 | 207 rides; calories equal kJ |
| Strava's own calculation | 14.95 | 830 rides from two riders, the same to three decimals |

The multipliers were fitted to the calories, moving time and average watts that the Strava API reports for one rider's 782 rides (2014–2026). A second rider's public Strava export on Kaggle confirmed the Strava value.

## Limits

- Garmin and other head units were not measured. Some estimate calories from heart rate, which breaks the relation.
- Short, hard Zwift races came out up to 6% low.
- The result is the power the app recorded. Indoors that may be the trainer's reading, which usually runs a few percent below a crank or pedal power meter.

The page is plain HTML and JavaScript with no dependencies.
