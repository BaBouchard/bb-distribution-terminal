export type SourcingLink = {
  store: string
  price: number
  url: string
  source: 'client' | 'found'
}

export type SourcingDeal = {
  id: string
  title: string
  retail: number
  clientPays: number
  links: SourcingLink[]
}

export const sourcingClient = {
  name: 'Points4Days',
  checkedOn: 'December 14, 2026',
  reviewed: 30,
  deals: [
    {
      id: 'hp-omnibook-starlit',
      title: 'HP OmniBook 3 16" 2K, Snapdragon C, 4GB, 128GB, Starlit Blue',
      retail: 199,
      clientPays: 212,
      links: [
        {
          store: 'Walmart',
          price: 199,
          url: 'https://www.walmart.com/ip/20663463409',
          source: 'client'
        }
      ]
    },
    {
      id: 'airpods-5',
      title: 'AirPods 5, active noise cancelling, USB-C case, white',
      retail: 89,
      clientPays: 100,
      links: [
        {
          store: 'Amazon',
          price: 89,
          url: 'https://www.amazon.com/dp/B0HJB69GJL',
          source: 'client'
        },
        {
          store: 'Walmart',
          price: 89,
          url: 'https://www.walmart.com/ip/20951672018',
          source: 'client'
        }
      ]
    },
    {
      id: 'airpods-5-wireless-case',
      title: 'AirPods 5 with wireless charging case, white',
      retail: 104,
      clientPays: 115,
      links: [
        {
          store: 'Amazon',
          price: 104,
          url: 'https://www.amazon.com/dp/B0HJB76H2V',
          source: 'client'
        }
      ]
    },
    {
      id: 'airpods-pro-3',
      title: 'AirPods Pro 3',
      retail: 149,
      clientPays: 160,
      links: [
        {
          store: 'Amazon',
          price: 149,
          url: 'https://www.amazon.com/dp/B0FQFB8FMG',
          source: 'client'
        },
        {
          store: 'Walmart',
          price: 149,
          url: 'https://www.walmart.com/ip/17835006350',
          source: 'client'
        }
      ]
    },
    {
      id: 'roku-stick-hd',
      title: 'Roku Streaming Stick HD (2025) with voice remote',
      retail: 19,
      clientPays: 21,
      links: [
        {
          store: 'Amazon',
          price: 19,
          url: 'https://www.amazon.com/dp/B0DXXYS4BJ',
          source: 'client'
        },
        {
          store: 'Walmart',
          price: 19,
          url: 'https://www.walmart.com/ip/13510121415',
          source: 'client'
        },
        {
          store: 'Roku',
          price: 19.99,
          url: 'https://www.roku.com/products/players/roku-streaming-stick',
          source: 'found'
        },
        {
          store: 'P.C. Richard & Son',
          price: 19.99,
          url: 'https://www.pcrichard.com/roku-streaming-stick-hd-streaming-device-for-tv-with-voice-remote-black/3840R.html',
          source: 'found'
        }
      ]
    },
    {
      id: 'ipad-air-m4-128',
      title: '11-inch iPad Air (M4), Wi-Fi, 128GB',
      retail: 599,
      clientPays: 601,
      links: [
        {
          store: 'Amazon · Space Gray',
          price: 599,
          url: 'https://a.co/d/04L53x0a',
          source: 'client'
        },
        {
          store: 'Amazon · Purple',
          price: 599,
          url: 'https://a.co/d/04mm0cpO',
          source: 'client'
        }
      ]
    },
    {
      id: 'watch-se-3',
      title: 'Apple Watch SE 3 GPS 40mm, sand sport band, starlight',
      retail: 179,
      clientPays: 180,
      links: [
        {
          store: 'Amazon',
          price: 179,
          url: 'https://www.amazon.com/dp/B0HJ9ZNRKT',
          source: 'client'
        }
      ]
    }
  ] satisfies SourcingDeal[]
}
