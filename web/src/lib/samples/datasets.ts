export interface SampleDatasetDef {
  id: "netflix" | "hr" | "cafe" | "retail" | "salon";
  name: string;
  filename: string;
  description: string;
  badge: string;
  csv: string;
}

export const SAMPLE_DATASETS: SampleDatasetDef[] = [
  {
    id: "netflix",
    name: "Netflix Catalog",
    filename: "netflix_catalog.csv",
    badge: "Entertainment",
    description: "Movies & TV shows with release year, IMDb ratings, votes, and country.",
    csv: `show_id,type,title,country,release_year,imdb_rating,votes,genre
s1,Movie,Glass Horizon,United States,2023,7.8,142500,Thriller
s2,TV Show,Midnight Signal,United Kingdom,2024,8.6,218400,Sci-Fi
s3,Movie,Monsoon Letters,India,2022,8.1,96300,Drama
s4,TV Show,Chef's Ledger,Japan,2023,8.4,84200,Documentary
s5,Movie,Northern Lights,Canada,2021,7.1,53100,Drama
s6,TV Show,Paper Empire,United States,2024,8.9,312000,Crime
s7,Movie,Velvet Encore,France,2020,6.9,41800,Romance
s8,TV Show,Orbital Nine,South Korea,2024,8.7,264500,Sci-Fi
s9,Movie,The Last Ferry,India,2023,7.9,78400,Thriller
s10,Movie,Concrete Bloom,United States,2022,7.4,119200,Comedy
s11,TV Show,Cold Harbor,Norway,2021,8.2,105600,Crime
s12,Movie,Sunlit Alley,Spain,2024,7.6,64900,Drama`,
  },
  {
    id: "hr",
    name: "HR Workforce",
    filename: "hr_workforce.csv",
    badge: "People & HR",
    description: "Employee directory with departments, roles, tenure, age, and salary.",
    csv: `emp_id,employee_name,email,department,role,hire_date,age,salary,satisfaction_score
E101,Maya Lin,maya.lin@company.com,Engineering,Senior Engineer,2021-03-15,32,$138000,4.6
E102,Devon Brooks,devon.b@company.com,Sales,Account Executive,2022-06-01,29,$94000,4.1
E103,Priya Nair,priya.nair@company.com,Engineering,Staff Engineer,2019-11-10,36,$162000,4.8
E104,Carlos Vega,carlos.v@company.com,Support,Support Lead,2021-08-20,31,$78000,4.3
E105,Hannah Kim,hannah.k@company.com,Product,Product Manager,2022-01-12,30,$128000,4.5
E106,Liam Patel,liam.p@company.com,Sales,Sales Manager,2020-04-18,35,$118000,4.0
E107,Nora Scott,nora.s@company.com,People,HR Partner,2023-02-05,28,$86000,4.4
E108,Owen Chen,owen.c@company.com,Engineering,Backend Engineer,2023-07-10,27,$116000,4.2
E109,Sofia Alvarez,sofia.a@company.com,Support,Customer Specialist,2024-01-15,25,$64000,4.1
E110,Ethan Ross,ethan.r@company.com,Product,Product Designer,2021-09-01,33,$119000,4.7`,
  },
  {
    id: "cafe",
    name: "Cafe Sales",
    filename: "cafe_sales.csv",
    badge: "Food & Beverage",
    description: "Daily cafe orders with item categories, units, revenue, and cost.",
    csv: `order_date,item,category,units,revenue,cost,payment_method
2025-01-04,Oat Latte,Coffee,42,$252.00,$75.60,Card
2025-01-11,Cold Brew,Coffee,35,$192.50,$49.00,Card
2025-01-18,Almond Croissant,Pastry,28,$140.00,$50.40,Cash
2025-01-25,Matcha Latte,Tea,24,$156.00,$52.80,Card
2025-02-02,Oat Latte,Coffee,55,$330.00,$99.00,Card
2025-02-09,Cold Brew,Coffee,44,$242.00,$61.60,Card
2025-02-16,Almond Croissant,Pastry,36,$180.00,$64.80,Card
2025-02-23,Chai Latte,Tea,30,$180.00,$54.00,Cash
2025-03-03,Oat Latte,Coffee,64,$384.00,$115.20,Card
2025-03-10,Cold Brew,Coffee,58,$319.00,$81.20,Card
2025-03-17,Matcha Latte,Tea,34,$221.00,$74.80,Card
2025-03-24,Almond Croissant,Pastry,41,$205.00,$73.80,Cash`,
  },
  {
    id: "retail",
    name: "Retail Orders",
    filename: "retail_orders.csv",
    badge: "Retail",
    description: "Multi-region retail transactions with SKUs, quantity, revenue, and cost.",
    csv: `order_date,region,category,product,quantity,revenue,cost
2025-01-05,North,Electronics,Wireless Mouse,18,$720.00,$324.00
2025-01-14,West,Accessories,USB-C Hub,24,$1080.00,$432.00
2025-01-22,East,Audio,Desk Speaker,10,$950.00,$460.00
2025-02-03,South,Electronics,Mechanical Keyboard,14,$1540.00,$700.00
2025-02-12,North,Accessories,Laptop Stand,22,$880.00,$308.00
2025-02-21,West,Audio,Noise-Cancel Headset,12,$1800.00,$840.00
2025-03-04,East,Electronics,Wireless Mouse,25,$1000.00,$450.00
2025-03-11,South,Accessories,USB-C Hub,30,$1350.00,$540.00
2025-03-19,North,Audio,Noise-Cancel Headset,16,$2400.00,$1120.00
2025-03-27,West,Electronics,Mechanical Keyboard,19,$2090.00,$950.00`,
  },
  {
    id: "salon",
    name: "Salon Bookings",
    filename: "salon_bookings.csv",
    badge: "Salon & Services",
    description: "Appointment bookings with services, stylists, duration, and price.",
    csv: `booking_date,service,stylist,duration_min,price,rating
2025-01-06,Balayage & Gloss,Elena,150,$240.00,4.9
2025-01-13,Precision Haircut,Marcus,45,$75.00,4.8
2025-01-20,Keratin Treatment,Priya,120,$210.00,4.9
2025-02-04,Balayage & Gloss,Elena,150,$240.00,5.0
2025-02-11,Blowout & Style,Sofia,45,$65.00,4.7
2025-02-19,Precision Haircut,Marcus,45,$75.00,4.8
2025-03-02,Color Refresh,Elena,90,$145.00,4.9
2025-03-09,Keratin Treatment,Priya,120,$210.00,5.0
2025-03-16,Precision Haircut,Marcus,45,$75.00,4.7
2025-03-23,Balayage & Gloss,Elena,150,$240.00,5.0`,
  },
];

export function getSampleDatasetById(id: string): SampleDatasetDef | undefined {
  return SAMPLE_DATASETS.find((s) => s.id === id);
}
