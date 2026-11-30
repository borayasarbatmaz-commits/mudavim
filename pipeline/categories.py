"""OSM etiketleri ve Overture kategorilerini Müdavim kategorilerine eşler.

Kategori anahtarları src/data/catalog.js ile birebir aynı olmalı.
Eşlenemeyen yerler (ofis, okul, cami, banka vb.) veri setine alınmaz.
"""
import re

# --- OSM ---------------------------------------------------------------

OSM_SHOP = {
    "department_store": "avm", "mall": "avm", "hairdresser": "kuafor", "beauty": "kuafor",
    "musical_instrument": "muzik", "music": "muzik", "photo": "fotograf", "watches": "kuyumcu",
    "party": "hediyelik", "plumbing": "tesisat", "baby_goods": "bebek", "alcohol": "bufe",
    "hardware": "hirdavat", "doityourself": "yapi_market", "trade": "yapi_market",
    "paint": "boya", "electrical": "elektrik", "lighting": "elektrik", "bathroom_furnishing": "tesisat",
    "car_parts": "oto_parca", "tyres": "oto_parca", "car_repair": "oto_servis", "car": "oto_servis",
    "motorcycle": "oto_parca",
    "stationery": "kirtasiye", "copyshop": "kirtasiye", "books": "kitapci",
    "greengrocer": "manav", "farm": "manav",
    "supermarket": "market", "convenience": "market", "general": "market", "frozen_food": "market",
    "bakery": "firin", "pastry": "pastane", "confectionery": "tatlici", "chocolate": "tatlici",
    "butcher": "kasap", "deli": "sarkuteri", "cheese": "sarkuteri", "dairy": "sarkuteri",
    "nuts": "kuruyemis", "spices": "kuruyemis", "seafood": "balikci",
    "tea": "cay_kahve", "coffee": "cay_kahve", "beverages": "market", "water": "market",
    "clothes": "giyim", "fashion": "giyim", "boutique": "giyim", "baby_goods": "giyim",
    "shoes": "ayakkabi", "bag": "canta", "leather": "canta",
    "fabric": "tuhafiye", "sewing": "tuhafiye", "haberdashery": "tuhafiye", "wool": "tuhafiye",
    "tailor": "terzi", "curtain": "perde", "interior_decoration": "perde", "carpet": "perde",
    "florist": "cicekci", "garden_centre": "cicekci",
    "chemist": "kozmetik", "cosmetics": "kozmetik", "perfumery": "kozmetik", "beauty": "kozmetik",
    "electronics": "elektronik", "computer": "elektronik", "hifi": "elektronik",
    "mobile_phone": "telefoncu", "telecommunication": "telefoncu",
    "appliance": "beyaz_esya", "furniture": "mobilya", "bed": "mobilya", "kitchen": "mobilya",
    "houseware": "zuccaciye", "variety_store": "zuccaciye", "household_linen": "zuccaciye",
    "gift": "hediyelik", "toys": "oyuncak", "pet": "petshop",
    "jewelry": "kuyumcu", "optician": "optik",
    "kiosk": "bufe", "newsagent": "bufe", "tobacco": "bufe",
    "sports": "spor", "outdoor": "spor", "bicycle": "bisiklet",
    "medical_supply": "eczane", "herbalist": "kuruyemis",
    "glaziery": "yapi_market", "doors": "yapi_market", "tiles": "yapi_market",
    "locksmith": "anahtarci", "key_cutter": "anahtarci",
}

OSM_SHOP.update({"baby_goods": "bebek", "hairdresser": "kuafor"})

OSM_AMENITY = {
    "pharmacy": "eczane", "cafe": "kafe", "ice_cream": "tatlici", "marketplace": "pazar",
    "fuel": "akaryakit",
}

OSM_CRAFT = {
    "tailor": "terzi", "dressmaker": "terzi", "shoemaker": "ayakkabi",
    "key_cutter": "anahtarci", "upholsterer": "mobilya",
}

CUISINE_RULES = [
    ("pizza", "pizzaci"), ("kebab", "kebapci"), ("doner", "donerci"), ("döner", "donerci"),
    ("soup", "corbaci"), ("pide", "pideci"), ("lahmacun", "pideci"), ("burger", "fastfood"),
    ("chicken", "fastfood"), ("sandwich", "fastfood"), ("fish", "balikci_rest"), ("seafood", "balikci_rest"),
    ("turkish", "lokanta"), ("regional", "lokanta"), ("meat", "kebapci"), ("dessert", "tatlici"),
    ("coffee", "kafe"), ("tea", "kafe"), ("breakfast", "kafe"),
]


def osm_category(tags):
    if strong_name(tags.get("name")) == "cigkofte":
        return "cigkofte"
    shop = tags.get("shop")
    if shop:
        return OSM_SHOP.get(shop)
    craft = tags.get("craft")
    if craft:
        return OSM_CRAFT.get(craft)
    amenity = tags.get("amenity")
    if amenity in ("restaurant", "fast_food"):
        cuisine = (tags.get("cuisine") or "").lower()
        name = (tags.get("name") or "").lower()
        for key, cat in CUISINE_RULES:
            if key in cuisine:
                return cat
        cat = name_hint(name)
        if cat:
            return cat
        return "fastfood" if amenity == "fast_food" else "restoran"
    if amenity:
        return OSM_AMENITY.get(amenity)
    return None


# İsimden ipucu (OSM'de cuisine etiketi çoğu zaman boş)
NAME_HINTS = [
    ("çiğköfte", "cigkofte"), ("çiğ köfte", "cigkofte"), ("cigkofte", "cigkofte"), ("cig kofte", "cigkofte"),
    ("komagene", "cigkofte"), ("oses çiğköfte", "cigkofte"), ("oses cigkofte", "cigkofte"), ("battalbey", "cigkofte"),
    ("pizza", "pizzaci"), ("kebap", "kebapci"), ("kebab", "kebapci"), ("ocakbaşı", "kebapci"),
    ("döner", "donerci"), ("doner", "donerci"),
    ("beyran", "corbaci"), ("çorba", "corbaci"), ("corba", "corbaci"), ("işkembe", "corbaci"), ("iskembe", "corbaci"), ("kelle paça", "corbaci"),
    ("pide", "pideci"), ("lahmacun", "pideci"), ("burger", "fastfood"), ("köfte", "kebapci"),
    ("lokanta", "lokanta"), ("ev yemek", "lokanta"), ("balık", "balikci_rest"), ("tatlı", "tatlici"),
    ("baklava", "tatlici"), ("künefe", "tatlici"), ("börek", "firin"), ("simit", "firin"),
]


# İsimde açıkça geçen dükkan türü (Overture kategorisi yanlış olabildiği için önceliklidir)
STRONG_NAME = [
    ("çiğköfte", "cigkofte"), ("çiğ köfte", "cigkofte"), ("cigkofte", "cigkofte"),
    ("komagene", "cigkofte"), ("battalbey", "cigkofte"),
    ("ev tekstil", "perde"), ("perde", "perde"),
    ("eczane", "eczane"), ("kırtasiye", "kirtasiye"), ("hırdavat", "hirdavat"), ("nalbur", "yapi_market"),
    ("manav", "manav"), ("kasap", "kasap"), ("şarküteri", "sarkuteri"), ("pastane", "pastane"), ("fırın", "firin"),
    ("çiçek", "cicekci"), ("terzi", "terzi"), ("tuhafiye", "tuhafiye"), ("yedek parça", "oto_parca"),
    ("tesisat", "tesisat"), ("elektrik", "elektrik"), ("kuruyemiş", "kuruyemis"), ("aktar", "kuruyemis"), ("kitap", "kitapci"),
    ("züccaciye", "zuccaciye"), ("optik", "optik"), ("kuyumcu", "kuyumcu"), ("petshop", "petshop"), ("pet shop", "petshop"),
]


def strong_name(name):
    n = (name or "").replace("İ", "i").replace("I", "ı").lower()
    if "oto elektrik" in n:
        return "oto_servis"
    for key, cat in STRONG_NAME:
        if key in n:
            return cat
    return None


def name_hint(name):
    n = (name or "").replace("İ", "i").replace("I", "ı").lower()
    for key, cat in NAME_HINTS:
        if key in n:
            return cat
    return None


# --- Overture (Foursquare, Meta, Microsoft kaynaklı) ---------------------
# Sanayi, kargo, sağlık/danışmanlık, emlak vb. kategoriler alt-metin çakışmasıyla perakendeye düşmemeli.
OVERTURE_EXCLUDE = (
    "fabricat", "manufactur", "industrial", "wholesale", "factory", "metal", "mining", "chemical",
    "delivery", "courier", "freight", "logistic", "shipping", "moving", "warehouse", "storage",
    "nutrition", "dietitian", "clinic", "hospital", "doctor", "dentist", "medical_center", "veterinar",
    "real_estate", "property", "retirement", "nursing_home", "law_firm", "attorney", "accounting",
    "insurance", "bank", "financial", "agency", "consulting", "software", "it_service",
    "car_wash", "parking", "towing", "car_rental", "hair_salon", "beauty_salon", "barber", "spa",
    "school", "college", "university", "preschool", "daycare", "mosque", "church", "hotel", "motel",
    "auto_body", "painter", "painting_studio", "commercial_print",
)

# Overture kategori adları İngilizce snake_case. Sıra önemli: özelden genele.
# Her kural tam snake_case kelime sınırıyla eşleşir (ör. "deli" -> "delivery" ile eşleşmez).
OVERTURE_RULES = [
    ("pizza", "pizzaci"), ("pizzeria", "pizzaci"), ("kebab", "kebapci"), ("doner", "donerci"), ("soup", "corbaci"),
    ("pide", "pideci"), ("burger", "fastfood"), ("fast_food", "fastfood"), ("sandwich", "fastfood"),
    ("seafood_restaurant", "balikci_rest"), ("fish_restaurant", "balikci_rest"),
    ("turkish_restaurant", "lokanta"), ("steakhouse", "kebapci"), ("meatball", "kebapci"),
    ("dessert", "tatlici"), ("ice_cream", "tatlici"), ("candy", "tatlici"), ("chocolate", "tatlici"),
    ("patisserie", "pastane"), ("pastry", "pastane"), ("cake", "pastane"), ("bakery", "firin"),
    ("coffee", "kafe"), ("cafe", "kafe"), ("tea_room", "kafe"), ("tea_house", "kafe"), ("restaurant", "restoran"),
    ("butcher", "kasap"), ("meat_shop", "kasap"), ("seafood_market", "balikci"), ("fish_market", "balikci"),
    ("fruits_and_vegetables", "manav"), ("fruit_and_vegetable", "manav"), ("greengrocer", "manav"),
    ("produce_market", "manav"), ("produce_stand", "manav"), ("farmers_market", "pazar"),
    ("grocery", "market"), ("supermarket", "market"), ("convenience", "market"),
    ("deli", "sarkuteri"), ("delicatessen", "sarkuteri"), ("cheese", "sarkuteri"),
    ("nut_shop", "kuruyemis"), ("nuts", "kuruyemis"), ("dried_fruit", "kuruyemis"), ("spice", "kuruyemis"), ("herbs_and_spices", "kuruyemis"),
    ("hardware", "hirdavat"), ("home_improvement", "yapi_market"), ("building_supply", "yapi_market"),
    ("paint_store", "boya"), ("paint_and_wallpaper", "boya"), ("paint_supply", "boya"),
    ("electrical_supply", "elektrik"), ("lighting_store", "elektrik"), ("lighting_fixtures", "elektrik"),
    ("plumbing", "tesisat"), ("auto_parts", "oto_parca"), ("tire", "oto_parca"), ("tires", "oto_parca"),
    ("auto_repair", "oto_servis"), ("car_repair", "oto_servis"),
    ("office_supplies", "kirtasiye"), ("stationery", "kirtasiye"), ("copy_shop", "kirtasiye"),
    ("bookstore", "kitapci"), ("book_store", "kitapci"),
    ("shoe", "ayakkabi"), ("shoes", "ayakkabi"), ("handbag", "canta"), ("luggage", "canta"), ("leather_goods", "canta"),
    ("fabric_store", "tuhafiye"), ("fabric_shop", "tuhafiye"), ("fabric", "tuhafiye"),
    ("sewing", "tuhafiye"), ("knitting", "tuhafiye"), ("haberdashery", "tuhafiye"),
    ("tailor", "terzi"), ("alteration", "terzi"), ("curtain", "perde"), ("carpet", "perde"),
    ("home_decor", "perde"), ("flower", "cicekci"), ("florist", "cicekci"), ("nursery_and_garden", "cicekci"),
    ("pharmacy", "eczane"), ("drugstore", "eczane"), ("cosmetic", "kozmetik"), ("cosmetics", "kozmetik"), ("beauty_product", "kozmetik"),
    ("mobile_phone", "telefoncu"), ("electronics_store", "elektronik"), ("computer_store", "elektronik"), ("electronics", "elektronik"),
    ("appliance_store", "beyaz_esya"), ("home_appliance", "beyaz_esya"), ("furniture", "mobilya"),
    ("kitchen_supply", "zuccaciye"), ("houseware", "zuccaciye"), ("discount_store", "zuccaciye"), ("gift", "hediyelik"),
    ("toy", "oyuncak"), ("toys", "oyuncak"), ("pet_store", "petshop"), ("pet_supplies", "petshop"),
    ("jewelry", "kuyumcu"), ("jeweler", "kuyumcu"), ("optical", "optik"), ("eyewear", "optik"),
    ("sporting_goods", "spor"), ("bicycle", "bisiklet"), ("gas_station", "akaryakit"),
    ("locksmith", "anahtarci"), ("clothing", "giyim"), ("fashion", "giyim"), ("boutique", "giyim"),
]

_OVERTURE_PATTERNS = [(re.compile(rf"(?:^|_){re.escape(key)}(?:_|$)"), mc) for key, mc in OVERTURE_RULES]


def overture_category(cat):
    if not cat:
        return None
    c = cat.lower().strip()
    if any(ex in c for ex in OVERTURE_EXCLUDE):
        return None
    for pat, mc in _OVERTURE_PATTERNS:
        if pat.search(c):
            return mc
    return None
