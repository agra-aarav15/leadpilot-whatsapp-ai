require('dotenv').config();

const config = {
  port: Number(process.env.PORT || 3002),
  ai: {
    baseUrl: process.env.AI_BASE_URL || 'https://api.openai.com/v1',
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL || 'gpt-4o-mini',
  },
  business: {
    name: process.env.BUSINESS_NAME || 'My Business',
    offer: process.env.BUSINESS_OFFER || 'our products and services',
    tone: process.env.BUSINESS_TONE || 'friendly, concise',
  },
  ownerNumber: process.env.OWNER_NUMBER || '',
};

module.exports = config;
