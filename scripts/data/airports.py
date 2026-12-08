# Dữ liệu tham chiếu sân bay (IATA) cho Petvisa CRM. Sinh migrations/0019 bằng scripts/gen-airports-sql.py.
# (iata, tên sân bay, thành phố, quốc gia, mã nước ISO2, khu vực, quốc tế 1/0)
VN = [
 ("SGN","Sân bay quốc tế Tân Sơn Nhất","TP Hồ Chí Minh",1),("HAN","Sân bay quốc tế Nội Bài","Hà Nội",1),
 ("DAD","Sân bay quốc tế Đà Nẵng","Đà Nẵng",1),("CXR","Sân bay quốc tế Cam Ranh","Nha Trang (Khánh Hòa)",1),
 ("PQC","Sân bay quốc tế Phú Quốc","Phú Quốc (Kiên Giang)",1),("HPH","Sân bay quốc tế Cát Bi","Hải Phòng",1),
 ("VCA","Sân bay quốc tế Cần Thơ","Cần Thơ",1),("VII","Sân bay quốc tế Vinh","Vinh (Nghệ An)",1),
 ("HUI","Sân bay quốc tế Phú Bài","Huế",1),("DLI","Sân bay quốc tế Liên Khương","Đà Lạt (Lâm Đồng)",1),
 ("VDO","Sân bay quốc tế Vân Đồn","Vân Đồn (Quảng Ninh)",1),("THD","Sân bay Thọ Xuân","Thanh Hóa",1),
 ("UIH","Sân bay Phù Cát","Quy Nhơn (Bình Định)",0),("BMV","Sân bay Buôn Ma Thuột","Buôn Ma Thuột (Đắk Lắk)",0),
 ("VCL","Sân bay Chu Lai","Chu Lai (Quảng Nam)",0),("VKG","Sân bay Rạch Giá","Rạch Giá (Kiên Giang)",0),
 ("PXU","Sân bay Pleiku","Pleiku (Gia Lai)",0),("TBB","Sân bay Tuy Hòa","Tuy Hòa (Phú Yên)",0),
 ("CAH","Sân bay Cà Mau","Cà Mau",0),("VCS","Sân bay Côn Đảo","Côn Đảo (Bà Rịa - Vũng Tàu)",0),
 ("DIN","Sân bay Điện Biên Phủ","Điện Biên Phủ",0),("VDH","Sân bay Đồng Hới","Đồng Hới (Quảng Bình)",0),
]
W = {
 # Bắc Mỹ
 ("US","Hoa Kỳ","Bắc Mỹ"): [("JFK","John F. Kennedy","New York"),("EWR","Newark Liberty","Newark (New York)"),("LGA","LaGuardia","New York"),("LAX","Los Angeles","Los Angeles"),("SFO","San Francisco","San Francisco"),("SJC","San Jose","San Jose"),("OAK","Oakland","Oakland"),("SEA","Seattle-Tacoma","Seattle"),("PDX","Portland","Portland"),("SAN","San Diego","San Diego"),("LAS","Harry Reid","Las Vegas"),("PHX","Phoenix Sky Harbor","Phoenix"),("DEN","Denver","Denver"),("DFW","Dallas/Fort Worth","Dallas"),("IAH","George Bush Intercontinental","Houston"),("AUS","Austin-Bergstrom","Austin"),("ORD","O'Hare","Chicago"),("ATL","Hartsfield-Jackson","Atlanta"),("MIA","Miami","Miami"),("MCO","Orlando","Orlando"),("TPA","Tampa","Tampa"),("FLL","Fort Lauderdale","Fort Lauderdale"),("BOS","Logan","Boston"),("IAD","Washington Dulles","Washington, D.C."),("DCA","Reagan National","Washington, D.C."),("PHL","Philadelphia","Philadelphia"),("DTW","Detroit Metro","Detroit"),("MSP","Minneapolis-Saint Paul","Minneapolis"),("CLT","Charlotte Douglas","Charlotte"),("SLC","Salt Lake City","Salt Lake City"),("HNL","Daniel K. Inouye","Honolulu"),("ANC","Ted Stevens","Anchorage"),("GUM","Antonio B. Won Pat","Guam"),("SAT","San Antonio","San Antonio"),("RDU","Raleigh-Durham","Raleigh"),("BNA","Nashville","Nashville"),("STL","St. Louis Lambert","St. Louis"),("SMF","Sacramento","Sacramento"),("SNA","John Wayne","Orange County")],
 ("CA","Canada","Bắc Mỹ"): [("YYZ","Toronto Pearson","Toronto"),("YVR","Vancouver","Vancouver"),("YUL","Montréal-Trudeau","Montréal"),("YYC","Calgary","Calgary"),("YEG","Edmonton","Edmonton"),("YOW","Ottawa","Ottawa"),("YWG","Winnipeg","Winnipeg"),("YHZ","Halifax Stanfield","Halifax"),("YQB","Québec Jean Lesage","Québec"),("YXE","Saskatoon","Saskatoon"),("YYJ","Victoria","Victoria")],
 ("MX","Mexico","Bắc Mỹ"): [("MEX","Mexico City","Mexico City"),("CUN","Cancún","Cancún")],
 # Nam Mỹ
 ("BR","Brazil","Nam Mỹ"): [("GRU","São Paulo/Guarulhos","São Paulo"),("GIG","Rio de Janeiro/Galeão","Rio de Janeiro"),("BSB","Brasília","Brasília"),("CNF","Belo Horizonte/Confins","Belo Horizonte"),("POA","Porto Alegre","Porto Alegre"),("REC","Recife","Recife")],
 ("AR","Argentina","Nam Mỹ"): [("EZE","Ministro Pistarini","Buenos Aires")],
 ("CL","Chile","Nam Mỹ"): [("SCL","Arturo Merino Benítez","Santiago")],
 ("CO","Colombia","Nam Mỹ"): [("BOG","El Dorado","Bogotá")],
 ("PE","Peru","Nam Mỹ"): [("LIM","Jorge Chávez","Lima")],
 # Châu Âu
 ("GB","Vương quốc Anh","châu Âu"): [("LHR","Heathrow","London"),("LGW","Gatwick","London"),("STN","Stansted","London"),("MAN","Manchester","Manchester"),("EDI","Edinburgh","Edinburgh"),("BHX","Birmingham","Birmingham"),("GLA","Glasgow","Glasgow")],
 ("IE","Ireland","châu Âu"): [("DUB","Dublin","Dublin")],
 ("FR","Pháp","châu Âu"): [("CDG","Charles de Gaulle","Paris"),("ORY","Orly","Paris"),("NCE","Nice Côte d'Azur","Nice"),("LYS","Lyon-Saint Exupéry","Lyon"),("MRS","Marseille Provence","Marseille"),("TLS","Toulouse-Blagnac","Toulouse"),("BOD","Bordeaux-Mérignac","Bordeaux")],
 ("DE","Đức","châu Âu"): [("FRA","Frankfurt","Frankfurt"),("MUC","München","München"),("BER","Berlin Brandenburg","Berlin"),("DUS","Düsseldorf","Düsseldorf"),("HAM","Hamburg","Hamburg"),("CGN","Köln/Bonn","Köln"),("STR","Stuttgart","Stuttgart"),("LEJ","Leipzig/Halle","Leipzig")],
 ("NL","Hà Lan","châu Âu"): [("AMS","Schiphol","Amsterdam"),("RTM","Rotterdam The Hague","Rotterdam"),("EIN","Eindhoven","Eindhoven")],
 ("BE","Bỉ","châu Âu"): [("BRU","Brussels","Brussels")],
 ("LU","Luxembourg","châu Âu"): [("LUX","Luxembourg","Luxembourg")],
 ("CH","Thụy Sĩ","châu Âu"): [("ZRH","Zürich","Zürich"),("GVA","Genève","Genève"),("BSL","EuroAirport Basel","Basel")],
 ("AT","Áo","châu Âu"): [("VIE","Vienna","Vienna")],
 ("IT","Ý","châu Âu"): [("FCO","Roma Fiumicino","Roma"),("MXP","Milano Malpensa","Milano"),("LIN","Milano Linate","Milano"),("VCE","Venezia Marco Polo","Venezia"),("NAP","Napoli","Napoli"),("BLQ","Bologna","Bologna"),("CTA","Catania","Catania")],
 ("ES","Tây Ban Nha","châu Âu"): [("MAD","Madrid-Barajas","Madrid"),("BCN","Barcelona-El Prat","Barcelona"),("AGP","Málaga","Málaga"),("PMI","Palma de Mallorca","Palma"),("VLC","Valencia","Valencia")],
 ("PT","Bồ Đào Nha","châu Âu"): [("LIS","Lisbon Humberto Delgado","Lisbon"),("OPO","Porto","Porto"),("FAO","Faro","Faro")],
 ("DK","Đan Mạch","châu Âu"): [("CPH","Copenhagen","Copenhagen")],
 ("SE","Thụy Điển","châu Âu"): [("ARN","Stockholm Arlanda","Stockholm"),("GOT","Göteborg Landvetter","Göteborg")],
 ("NO","Na Uy","châu Âu"): [("OSL","Oslo Gardermoen","Oslo"),("BGO","Bergen","Bergen")],
 ("FI","Phần Lan","châu Âu"): [("HEL","Helsinki-Vantaa","Helsinki")],
 ("IS","Iceland","châu Âu"): [("KEF","Keflavík","Reykjavík")],
 ("PL","Ba Lan","châu Âu"): [("WAW","Warsaw Chopin","Warsaw"),("KRK","Kraków","Kraków"),("GDN","Gdańsk","Gdańsk"),("WRO","Wrocław","Wrocław")],
 ("CZ","Séc","châu Âu"): [("PRG","Václav Havel","Praha")],
 ("SK","Slovakia","châu Âu"): [("BTS","Bratislava","Bratislava")],
 ("HU","Hungary","châu Âu"): [("BUD","Budapest","Budapest")],
 ("RO","Romania","châu Âu"): [("OTP","Henri Coandă","Bucharest"),("CLJ","Cluj-Napoca","Cluj-Napoca")],
 ("BG","Bulgaria","châu Âu"): [("SOF","Sofia","Sofia")],
 ("GR","Hy Lạp","châu Âu"): [("ATH","Athens","Athens"),("SKG","Thessaloniki","Thessaloniki")],
 ("HR","Croatia","châu Âu"): [("ZAG","Zagreb","Zagreb")],
 ("SI","Slovenia","châu Âu"): [("LJU","Ljubljana","Ljubljana")],
 ("EE","Estonia","châu Âu"): [("TLL","Tallinn","Tallinn")],
 ("LV","Latvia","châu Âu"): [("RIX","Riga","Riga")],
 ("LT","Lithuania","châu Âu"): [("VNO","Vilnius","Vilnius")],
 ("MT","Malta","châu Âu"): [("MLA","Malta","Valletta")],
 ("CY","Síp","châu Âu"): [("LCA","Larnaca","Larnaca")],
 ("MD","Moldova","châu Âu"): [("RMO","Chișinău","Chișinău")],
 ("UA","Ukraine","châu Âu"): [("KBP","Boryspil","Kyiv")],
 ("RS","Serbia","châu Âu"): [("BEG","Belgrade Nikola Tesla","Belgrade")],
 ("TR","Thổ Nhĩ Kỳ","châu Âu"): [("IST","Istanbul","Istanbul"),("SAW","Sabiha Gökçen","Istanbul"),("AYT","Antalya","Antalya")],
 ("RU","Nga","châu Âu"): [("SVO","Sheremetyevo","Moskva"),("DME","Domodedovo","Moskva"),("LED","Pulkovo","Saint Petersburg"),("VVO","Vladivostok","Vladivostok")],
 # Trung Đông
 ("AE","UAE","Trung Đông"): [("DXB","Dubai","Dubai"),("AUH","Zayed (Abu Dhabi)","Abu Dhabi")],
 ("QA","Qatar","Trung Đông"): [("DOH","Hamad","Doha")],
 ("SA","Ả Rập Xê Út","Trung Đông"): [("RUH","King Khalid","Riyadh"),("JED","King Abdulaziz","Jeddah")],
 ("IL","Israel","Trung Đông"): [("TLV","Ben Gurion","Tel Aviv")],
 ("KW","Kuwait","Trung Đông"): [("KWI","Kuwait","Kuwait")],
 ("BH","Bahrain","Trung Đông"): [("BAH","Bahrain","Manama")],
 ("OM","Oman","Trung Đông"): [("MCT","Muscat","Muscat")],
 # Đông Bắc Á
 ("JP","Nhật Bản","Đông Bắc Á"): [("NRT","Narita","Tokyo"),("HND","Haneda","Tokyo"),("KIX","Kansai","Osaka"),("ITM","Itami","Osaka"),("NGO","Chubu Centrair","Nagoya"),("FUK","Fukuoka","Fukuoka"),("CTS","New Chitose","Sapporo"),("OKA","Naha","Okinawa"),("SDJ","Sendai","Sendai"),("HIJ","Hiroshima","Hiroshima")],
 ("KR","Hàn Quốc","Đông Bắc Á"): [("ICN","Incheon","Seoul"),("GMP","Gimpo","Seoul"),("PUS","Gimhae","Busan"),("CJU","Jeju","Jeju"),("TAE","Daegu","Daegu"),("CJJ","Cheongju","Cheongju")],
 ("CN","Trung Quốc","Đông Bắc Á"): [("PEK","Bắc Kinh Thủ đô","Bắc Kinh"),("PKX","Bắc Kinh Đại Hưng","Bắc Kinh"),("PVG","Thượng Hải Phố Đông","Thượng Hải"),("SHA","Thượng Hải Hồng Kiều","Thượng Hải"),("CAN","Quảng Châu Bạch Vân","Quảng Châu"),("SZX","Thâm Quyến Bảo An","Thâm Quyến"),("CTU","Thành Đô Song Lưu","Thành Đô"),("TFU","Thành Đô Thiên Phủ","Thành Đô"),("CKG","Trùng Khánh","Trùng Khánh"),("KMG","Côn Minh","Côn Minh"),("NNG","Nam Ninh","Nam Ninh"),("XMN","Hạ Môn","Hạ Môn"),("HGH","Hàng Châu","Hàng Châu"),("XIY","Tây An","Tây An"),("WUH","Vũ Hán","Vũ Hán"),("NKG","Nam Kinh","Nam Kinh"),("TAO","Thanh Đảo","Thanh Đảo"),("TSN","Thiên Tân","Thiên Tân"),("HAK","Hải Khẩu","Hải Khẩu"),("SYX","Tam Á","Tam Á"),("CSX","Trường Sa (Hồ Nam)","Trường Sa"),("DLC","Đại Liên","Đại Liên")],
 ("HK","Hồng Kông","Đông Bắc Á"): [("HKG","Hong Kong","Hồng Kông")],
 ("MO","Ma Cao","Đông Bắc Á"): [("MFM","Macau","Ma Cao")],
 ("TW","Đài Loan","Đông Bắc Á"): [("TPE","Đào Viên","Đài Bắc"),("TSA","Tùng Sơn","Đài Bắc"),("KHH","Cao Hùng","Cao Hùng"),("RMQ","Đài Trung","Đài Trung")],
 ("MN","Mông Cổ","Đông Bắc Á"): [("UBN","Chinggis Khaan","Ulaanbaatar")],
 # Đông Nam Á
 ("SG","Singapore","Đông Nam Á"): [("SIN","Changi","Singapore")],
 ("TH","Thái Lan","Đông Nam Á"): [("BKK","Suvarnabhumi","Bangkok"),("DMK","Don Mueang","Bangkok"),("HKT","Phuket","Phuket"),("CNX","Chiang Mai","Chiang Mai"),("USM","Samui","Koh Samui"),("KBV","Krabi","Krabi"),("HDY","Hat Yai","Hat Yai"),("UTP","U-Tapao","Pattaya")],
 ("MY","Malaysia","Đông Nam Á"): [("KUL","Kuala Lumpur","Kuala Lumpur"),("PEN","Penang","Penang"),("BKI","Kota Kinabalu","Kota Kinabalu"),("KCH","Kuching","Kuching"),("JHB","Senai","Johor Bahru"),("LGK","Langkawi","Langkawi")],
 ("ID","Indonesia","Đông Nam Á"): [("CGK","Soekarno-Hatta","Jakarta"),("DPS","Ngurah Rai","Bali"),("SUB","Juanda","Surabaya"),("KNO","Kualanamu","Medan"),("UPG","Sultan Hasanuddin","Makassar"),("YIA","Yogyakarta","Yogyakarta")],
 ("PH","Philippines","Đông Nam Á"): [("MNL","Ninoy Aquino","Manila"),("CEB","Mactan-Cebu","Cebu"),("CRK","Clark","Clark"),("DVO","Davao","Davao")],
 ("KH","Campuchia","Đông Nam Á"): [("PNH","Techo (Phnom Penh)","Phnom Penh"),("SAI","Siem Reap-Angkor","Siem Reap"),("KOS","Sihanouk","Sihanoukville")],
 ("LA","Lào","Đông Nam Á"): [("VTE","Wattay","Viêng Chăn"),("LPQ","Luang Prabang","Luang Prabang"),("PKZ","Pakse","Pakse")],
 ("MM","Myanmar","Đông Nam Á"): [("RGN","Yangon","Yangon"),("MDL","Mandalay","Mandalay")],
 ("BN","Brunei","Đông Nam Á"): [("BWN","Brunei","Bandar Seri Begawan")],
 ("TL","Đông Timor","Đông Nam Á"): [("DIL","Presidente Nicolau Lobato","Dili")],
 # Nam Á
 ("IN","Ấn Độ","Nam Á"): [("DEL","Indira Gandhi","New Delhi"),("BOM","Chhatrapati Shivaji","Mumbai"),("BLR","Kempegowda","Bengaluru"),("MAA","Chennai","Chennai"),("HYD","Rajiv Gandhi","Hyderabad"),("CCU","Netaji Subhas Chandra Bose","Kolkata"),("COK","Cochin","Kochi"),("GOI","Goa Dabolim","Goa"),("AMD","Ahmedabad","Ahmedabad")],
 ("LK","Sri Lanka","Nam Á"): [("CMB","Bandaranaike","Colombo")],
 ("NP","Nepal","Nam Á"): [("KTM","Tribhuvan","Kathmandu")],
 ("BD","Bangladesh","Nam Á"): [("DAC","Hazrat Shahjalal","Dhaka")],
 ("PK","Pakistan","Nam Á"): [("KHI","Jinnah","Karachi"),("ISB","Islamabad","Islamabad")],
 ("MV","Maldives","Nam Á"): [("MLE","Velana","Malé")],
 # Châu Đại Dương
 ("AU","Úc","châu Đại Dương"): [("SYD","Sydney Kingsford Smith","Sydney"),("MEL","Melbourne Tullamarine","Melbourne"),("BNE","Brisbane","Brisbane"),("PER","Perth","Perth"),("ADL","Adelaide","Adelaide"),("CBR","Canberra","Canberra"),("OOL","Gold Coast","Gold Coast"),("CNS","Cairns","Cairns"),("DRW","Darwin","Darwin"),("HBA","Hobart","Hobart")],
 ("NZ","New Zealand","châu Đại Dương"): [("AKL","Auckland","Auckland"),("CHC","Christchurch","Christchurch"),("WLG","Wellington","Wellington"),("ZQN","Queenstown","Queenstown")],
 ("FJ","Fiji","châu Đại Dương"): [("NAN","Nadi","Nadi")],
 # Châu Phi
 ("ZA","Nam Phi","châu Phi"): [("JNB","O. R. Tambo","Johannesburg"),("CPT","Cape Town","Cape Town")],
 ("EG","Ai Cập","châu Phi"): [("CAI","Cairo","Cairo")],
 ("ET","Ethiopia","châu Phi"): [("ADD","Bole","Addis Ababa")],
 ("KE","Kenya","châu Phi"): [("NBO","Jomo Kenyatta","Nairobi")],
 ("MA","Maroc","châu Phi"): [("CMN","Mohammed V","Casablanca")],
 ("NG","Nigeria","châu Phi"): [("LOS","Murtala Muhammed","Lagos")],
}
EU_CODES = {"AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE"}

def rows():
    out = []
    for code, name, city, intl in VN:
        out.append((code, name, city, "Việt Nam", "VN", "Việt Nam", 1, intl))
    for (cc, country, region), items in W.items():
        for code, name, city in items:
            out.append((code, name if name.lower().startswith(("sân bay",)) else f"Sân bay {name}", city, country, cc, region, 0, 1))
    return out
