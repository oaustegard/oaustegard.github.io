# Calories to Watts

Estimates a ride's average power from the calories and moving time Strava shows. It is meant for rides where the rider has hidden power: Strava lets riders hide power and heart rate, but not calories.

**[Live](https://austegard.com/biking/calories-to-watts.html)** | **[Source](https://github.com/oaustegard/oaustegard.github.io/blob/main/biking/calories-to-watts.html)**

## Use

Enter the calories and moving time from the Strava activity, and pick what wrote the calories: Strava names the recording device or app on the activity page. The page shows average watts, the implied kJ of work and, if a rider weight is given, W/kg.

## Formula and multipliers

Calories on a ride with power are computed from the mechanical work, so

    average watts = multiplier × calories per minute of moving time

Strava shows the calorie figure that the uploading app or device sends, and calculates its own only when none is sent. Each source assumes its own efficiency, so the multiplier depends on the source:

| Calories written by | W per kcal/min | Measured on |
|---|---|---|
| Zwift | 17.5 | 19 rides, range 17.3–17.8. Zwift assumes 25% gross efficiency |
| Rouvy | 17.5 | 9 rides, range 17.4–17.6 |
| Wahoo ELEMNT with a power meter | 16.9 | 207 rides. Wahoo writes 1 kcal per kJ, which alone would give 16.7; Strava’s average watts run about 1.5% above its kJ |
| Strava's own calculation | 14.95 | 14.95 for both riders checked: 465 and 366 rides |

The multipliers were fitted to the calories, moving time and average watts that the Strava API reports for one rider's 782 rides (2014–2026). A second rider's public Strava export on Kaggle confirmed the Strava value.

## Limits

- Garmin and other head units were not measured. The Wahoo value is the nearest guess, and it fails where a device estimates calories from heart rate rather than from work.
- On short, hard Zwift races the estimate came out up to 6% below the recorded power.
- The estimate is of the power Zwift or the head unit recorded. Indoors that may be the trainer's reading, which usually runs a few percent below a crank or pedal power meter.

The page is plain HTML and JavaScript with no dependencies.
