#!/usr/bin/env python3
"""Structured, curated relations used for comparisons and follow-ups.

These tables are deliberately small and hand-checked.  They let the grounding
layer answer follow-up questions that need a second fact which is not in the
plain question/answer index:

* population and area, so "how many people live there?" and "which one is
  bigger?" can be answered from real numbers;
* moon counts and distances, so "how many moons does it have?" and "how far
  is it?" work after a planet question;
* importance, examples, differences, and extra detail, so "why is it
  important?", "give me an example", "how is it different?", and "tell me
  more" resolve against the current topic instead of a generic definition.

Everything is local data.  No external API and no third-party library.
"""

# Approximate population (people) and area (square kilometres).  Numbers are
# rounded and described with "about" so small year-to-year changes do not make
# the answer false.
COUNTRY_STATS = {
    "France": dict(population=68_000_000, area_km2=551_695),
    "Japan": dict(population=125_000_000, area_km2=377_975),
    "India": dict(population=1_430_000_000, area_km2=3_287_263),
    "China": dict(population=1_410_000_000, area_km2=9_596_961),
    "United States": dict(population=335_000_000, area_km2=9_833_517),
    "United Kingdom": dict(population=67_000_000, area_km2=243_610),
    "Germany": dict(population=84_000_000, area_km2=357_022),
    "Italy": dict(population=59_000_000, area_km2=301_340),
    "Spain": dict(population=48_000_000, area_km2=505_990),
    "Portugal": dict(population=10_000_000, area_km2=92_212),
    "Netherlands": dict(population=18_000_000, area_km2=41_850),
    "Belgium": dict(population=12_000_000, area_km2=30_528),
    "Switzerland": dict(population=9_000_000, area_km2=41_285),
    "Austria": dict(population=9_000_000, area_km2=83_879),
    "Sweden": dict(population=10_000_000, area_km2=450_295),
    "Norway": dict(population=5_500_000, area_km2=385_207),
    "Denmark": dict(population=6_000_000, area_km2=42_933),
    "Finland": dict(population=5_600_000, area_km2=338_455),
    "Poland": dict(population=38_000_000, area_km2=312_696),
    "Greece": dict(population=10_000_000, area_km2=131_957),
    "Ireland": dict(population=5_000_000, area_km2=70_273),
    "Russia": dict(population=144_000_000, area_km2=17_098_242),
    "Canada": dict(population=40_000_000, area_km2=9_984_670),
    "United States of America": dict(population=335_000_000, area_km2=9_833_517),
    "Mexico": dict(population=128_000_000, area_km2=1_964_375),
    "Brazil": dict(population=216_000_000, area_km2=8_515_767),
    "Argentina": dict(population=46_000_000, area_km2=2_780_400),
    "Chile": dict(population=20_000_000, area_km2=756_102),
    "Peru": dict(population=34_000_000, area_km2=1_285_216),
    "Colombia": dict(population=52_000_000, area_km2=1_141_748),
    "Australia": dict(population=26_000_000, area_km2=7_692_024),
    "New Zealand": dict(population=5_000_000, area_km2=268_021),
    "Indonesia": dict(population=277_000_000, area_km2=1_904_569),
    "Philippines": dict(population=117_000_000, area_km2=300_000),
    "Vietnam": dict(population=98_000_000, area_km2=331_212),
    "Thailand": dict(population=72_000_000, area_km2=513_120),
    "Malaysia": dict(population=34_000_000, area_km2=330_803),
    "Singapore": dict(population=6_000_000, area_km2=728),
    "South Korea": dict(population=52_000_000, area_km2=100_210),
    "Pakistan": dict(population=240_000_000, area_km2=881_913),
    "Bangladesh": dict(population=173_000_000, area_km2=148_460),
    "Nepal": dict(population=30_000_000, area_km2=147_181),
    "Sri Lanka": dict(population=22_000_000, area_km2=65_610),
    "Saudi Arabia": dict(population=36_000_000, area_km2=2_149_690),
    "Turkey": dict(population=85_000_000, area_km2=783_562),
    "Iran": dict(population=89_000_000, area_km2=1_648_195),
    "Egypt": dict(population=112_000_000, area_km2=1_001_450),
    "Nigeria": dict(population=223_000_000, area_km2=923_768),
    "South Africa": dict(population=60_000_000, area_km2=1_221_037),
    "Kenya": dict(population=55_000_000, area_km2=580_367),
    "Ethiopia": dict(population=126_000_000, area_km2=1_104_300),
}

# Moons are stated as lower bounds ("at least") because new small moons keep
# being confirmed.  Distances are averages in kilometres.
PLANET_STATS = {
    "Mercury": dict(moons=0, diameter_km=4_879, distance_from_sun_km=57_900_000),
    "Venus": dict(moons=0, diameter_km=12_104, distance_from_sun_km=108_200_000),
    "Earth": dict(moons=1, diameter_km=12_742, distance_from_sun_km=149_600_000),
    "Mars": dict(moons=2, diameter_km=6_779, distance_from_sun_km=227_900_000),
    "Jupiter": dict(moons=95, diameter_km=139_820, distance_from_sun_km=778_500_000),
    "Saturn": dict(moons=146, diameter_km=116_460, distance_from_sun_km=1_434_000_000),
    "Uranus": dict(moons=28, diameter_km=50_724, distance_from_sun_km=2_871_000_000),
    "Neptune": dict(moons=16, diameter_km=49_244, distance_from_sun_km=4_495_000_000),
}

# Fixed distances that people ask directly.
DISTANCES = [
    ("Sun", "Earth", 149_600_000,
     "The Sun is about 150 million kilometers (93 million miles) from Earth on average."),
    ("Moon", "Earth", 384_400,
     "The Moon is about 384,400 kilometers (239,000 miles) from Earth on average."),
]

# Why a topic matters.  Used for "why is it important?" follow-ups.
IMPORTANCE = [
    ("photosynthesis",
     "Photosynthesis is important because it produces oxygen and is the base of most food chains on Earth."),
    ("water",
     "Water is important because every living cell needs it, and it carries nutrients and helps control body temperature."),
    ("trees",
     "Trees are important because they produce oxygen, store carbon, and provide habitat for many species."),
    ("bees",
     "Bees are important because they pollinate many crops and wild plants, which helps food production."),
    ("sleep",
     "Sleep is important because it lets the body repair itself and helps the brain consolidate memories."),
    ("exercise",
     "Exercise is important because it strengthens the heart, muscles, and bones and supports mental health."),
    ("education",
     "Education is important because it builds skills and helps people make informed decisions."),
    ("vaccines",
     "Vaccines are important because they train the immune system to fight serious diseases safely."),
    ("electricity",
     "Electricity is important because it powers homes, hospitals, transport, and communication."),
    ("internet",
     "The internet is important because it lets people share information and communicate worldwide."),
    ("artificial intelligence",
     "Artificial intelligence is important because it can automate analysis and help with tasks at scale, but it still needs human oversight."),
    ("dna",
     "DNA is important because it carries the genetic instructions for building and running living things."),
    ("gravity",
     "Gravity is important because it keeps planets, stars, and galaxies together and keeps us on Earth."),
    ("sunlight",
     "Sunlight is important because it provides energy for photosynthesis and warmth for the planet."),
    ("reading",
     "Reading is important because it builds knowledge, vocabulary, and empathy."),
    ("recycling",
     "Recycling is important because it saves raw materials and reduces waste in landfills."),
    ("democracy",
     "Democracy is important because it lets people choose their leaders and hold them accountable."),
    ("biodiversity",
     "Biodiversity is important because it keeps ecosystems resilient and supports human food and medicine."),
    ("soil",
     "Soil is important because it supports plant growth and stores water and carbon."),
    ("the sun",
     "The Sun is important because it provides the light and heat that make life on Earth possible."),
]

# Concrete examples for "give me an example" follow-ups.
EXAMPLES = [
    ("photosynthesis",
     "An example is a green leaf using sunlight, water, and carbon dioxide to make glucose and release oxygen."),
    ("gravity",
     "An example is an apple falling to the ground, or the Moon staying in orbit around Earth."),
    ("electricity",
     "An example is the current that lights a bulb or charges a phone."),
    ("dna",
     "An example is the genetic instructions that determine a person's eye color."),
    ("greenhouse effect",
     "An example is a car left in the sun: sunlight passes in, but the trapped heat makes the inside warmer."),
    ("ecosystem",
     "An example is a pond, where plants, insects, fish, and microbes all depend on one another."),
    ("renewable energy",
     "An example is electricity from solar panels or wind turbines."),
    ("machine learning",
     "An example is a spam filter that learns from labeled emails to recognize new spam."),
    ("friction",
     "An example is the force that slows a sliding box or lets a car's tires grip the road."),
    ("evaporation",
     "An example is a puddle drying up on a warm day as water turns into vapor."),
]

# Additional detail for "tell me more" follow-ups.
EXTRA_FACTS = [
    ("black hole",
     "Black holes form when massive stars collapse. The boundary beyond which nothing can escape is called the event horizon, and the center is called the singularity."),
    ("photosynthesis",
     "In photosynthesis, chlorophyll captures light, water is split, and carbon dioxide is converted into glucose, releasing oxygen."),
    ("the sun",
     "The Sun is about 4.6 billion years old. Its energy comes from nuclear fusion, which turns hydrogen into helium."),
    ("sun",
     "The Sun is about 4.6 billion years old. Its energy comes from nuclear fusion, which turns hydrogen into helium."),
    ("gravity",
     "Gravity is one of the four fundamental forces. Einstein described it as the bending of space and time by mass and energy."),
    ("mammal",
     "Mammals are warm-blooded vertebrates. Most give birth to live young, feed them milk, and have hair or fur."),
    ("earth",
     "Earth is the third planet from the Sun and the only world known to support life. About 71 percent of its surface is covered by water."),
    ("dna",
     "DNA is a double helix made of four bases: adenine, thymine, guanine, and cytosine. The order of these bases encodes genes."),
    ("internet",
     "The internet is a network of networks. Data is split into packets and routed between computers using protocols such as TCP/IP."),
    ("water",
     "Water is a polar molecule. Its polarity lets it dissolve many substances and gives it a high boiling point."),
    ("moon",
     "The Moon is about 384,400 kilometers from Earth and is locked in synchronous rotation, so the same side always faces us."),
    ("jupiter",
     "Jupiter is a gas giant with a giant storm called the Great Red Spot. It has a strong magnetic field and dozens of moons."),
    ("saturn",
     "Saturn's rings are made mostly of ice and rock. The planet also has dozens of moons, including Titan."),
    ("volcano",
     "A volcano forms where molten rock, called magma, reaches the surface. Eruptions can build mountains and change the climate."),
    ("earthquake",
     "Earthquakes happen when stress built up along a fault suddenly releases, sending seismic waves through the ground."),
]

# Key differences for "how is it different from ..." follow-ups.  Both orders
# are generated so the phrasing the user picks does not matter.
DIFFERENCES = [
    ("mammal", "reptile",
     "Mammals are warm-blooded, have hair or fur, and feed their young milk. Reptiles are cold-blooded, have scales, and usually lay eggs on land."),
    ("mammal", "bird",
     "Mammals have hair or fur and feed their young milk. Birds have feathers, wings, and lay eggs."),
    ("mammal", "fish",
     "Mammals breathe air with lungs and feed their young milk. Fish breathe with gills and live in water."),
    ("bird", "fish",
     "Birds have feathers, wings, and breathe air with lungs. Fish have scales and gills and live in water."),
    ("mammal", "amphibian",
     "Mammals are warm-blooded and feed their young milk. Amphibians are cold-blooded and usually begin life in water."),
    ("reptile", "amphibian",
     "Reptiles have scales and lay eggs on land. Amphibians have moist skin and usually begin life in water."),
    ("reptile", "fish",
     "Reptiles breathe air with lungs and have scales. Fish breathe with gills and live in water."),
    ("bird", "insect",
     "Birds have feathers, wings, and a backbone. Insects have six legs, three body parts, and no backbone."),
    ("insect", "spider",
     "Insects have six legs and three body parts. Spiders have eight legs and two body parts."),
    ("planet", "star",
     "A planet orbits a star and does not make its own light. A star is a massive body that produces light through nuclear fusion."),
    ("planet", "moon",
     "A planet orbits a star and is large enough to be round. A moon orbits a planet."),
    ("weather", "climate",
     "Weather is the day-to-day state of the atmosphere. Climate is the average pattern over many years."),
    ("democracy", "dictatorship",
     "In a democracy, people choose their leaders through elections. In a dictatorship, one person or group holds power without free elections."),
]


def human_count(n):
    """Format a large count in words, e.g. 68000000 -> '68 million'."""
    if n >= 1_000_000_000:
        value = n / 1_000_000_000
        return f"{value:.2f}".rstrip("0").rstrip(".") + " billion"
    if n >= 1_000_000:
        value = n / 1_000_000
        return f"{value:.1f}".rstrip("0").rstrip(".") + " million"
    return f"{n:,}"


def add_relations(idx):
    """Add curated comparison/follow-up facts to the knowledge index."""
    for name, stats in COUNTRY_STATS.items():
        pop = human_count(stats["population"])
        area = f"{stats['area_km2']:,}"
        pop_answer = f"{name} has a population of about {pop} people."
        area_answer = f"{name} covers about {area} square kilometers."
        for q in (
            f"What is the population of {name}?",
            f"What is the population of {name}",
            f"How many people live in {name}?",
            f"How many people live in {name}",
        ):
            idx.add(q, pop_answer)
        for q in (
            f"What is the area of {name}?",
            f"What is the area of {name}",
            f"How large is {name}?",
            f"How big is {name}?",
        ):
            idx.add(q, area_answer)

    for name, stats in PLANET_STATS.items():
        moons = stats["moons"]
        if moons == 0:
            moon_answer = f"{name} has no moons."
        elif moons == 1:
            moon_answer = f"{name} has one moon."
        else:
            moon_answer = f"{name} has at least {moons} confirmed moons."
        for q in (
            f"How many moons does {name} have?",
            f"How many moons does {name} have",
            f"Does {name} have moons?",
        ):
            idx.add(q, moon_answer)

        distance = human_count(stats["distance_from_sun_km"])
        distance_answer = f"{name} is about {distance} kilometers from the Sun on average."
        for q in (
            f"How far is {name} from the Sun?",
            f"What is the distance from the Sun to {name}?",
            f"How far is {name} from the Sun",
        ):
            idx.add(q, distance_answer)

        diameter = f"{stats['diameter_km']:,}"
        diameter_answer = f"{name} is about {diameter} kilometers in diameter."
        for q in (
            f"What is the diameter of {name}?",
            f"What is the diameter of {name}",
            f"How big is {name}?",
            f"How large is {name}?",
        ):
            idx.add(q, diameter_answer)

    for near, far, _km, answer in DISTANCES:
        for q in (
            f"How far is the {near} from {far}?",
            f"How far is the {near} from {far}",
            f"What is the distance from {far} to the {near}?",
            f"How far away is the {near}?",
        ):
            idx.add(q, answer)

    for topic, answer in IMPORTANCE:
        for q in (
            f"Why is {topic} important?",
            f"Why is {topic} important",
            f"Why does {topic} matter?",
        ):
            idx.add(q, answer)

    for topic, answer in EXAMPLES:
        for q in (
            f"What is an example of {topic}?",
            f"Give me an example of {topic}.",
            f"Give an example of {topic}.",
        ):
            idx.add(q, answer)

    for topic, answer in EXTRA_FACTS:
        for q in (
            f"Tell me more about {topic}.",
            f"Tell me more about {topic}",
            f"More about {topic}.",
        ):
            idx.add(q, answer)

    for a, b, answer in DIFFERENCES:
        for x, y in ((a, b), (b, a)):
            article_x = "an" if x[0] in "aeiou" else "a"
            article_y = "an" if y[0] in "aeiou" else "a"
            for q in (
                f"How is {article_x} {x} different from {article_y} {y}?",
                f"How is {article_x} {x} different from {article_y} {y}",
                f"What is the difference between {article_x} {x} and {article_y} {y}?",
                f"How are {x}s different from {y}s?",
            ):
                idx.add(q, answer)
