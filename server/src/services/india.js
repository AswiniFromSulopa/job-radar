const CITIES = [
  'india', 'bengaluru', 'bangalore', 'mumbai', 'delhi', 'new delhi', 'noida', 'gurgaon', 'gurugram', 'hyderabad',
  'chennai', 'pune', 'kolkata', 'ahmedabad', 'jaipur', 'chandigarh', 'kochi', 'cochin', 'coimbatore', 'indore',
  'lucknow', 'nagpur', 'thiruvananthapuram', 'trivandrum', 'bhubaneswar', 'visakhapatnam', 'vadodara', 'surat',
  'mysuru', 'mysore', 'mangalore', 'faridabad', 'ghaziabad', 'navi mumbai', 'thane', 'nashik', 'patna', 'ranchi',
  'bhopal', 'dehradun', 'goa', 'karnataka', 'maharashtra', 'tamil nadu', 'telangana', 'kerala', 'gujarat',
  'haryana', 'uttar pradesh', 'rajasthan', 'west bengal', 'andhra pradesh', 'madhya pradesh', 'punjab',
];

const RE = new RegExp(`(^|[^a-z])(${CITIES.map((c) => c.replace(/\s+/g, '\\s+')).join('|')})([^a-z]|$)`, 'i');

/** True if the location text refers to a place in India. */
export const isIndia = (location) => !!location && RE.test(location);
