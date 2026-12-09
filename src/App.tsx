import { useEffect } from 'react';
import { Advantages } from './components/Advantages';
import { Booking } from './components/Booking';
import { CarBlueprint } from './components/car/CarBlueprint';
import { Contacts } from './components/Contacts';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { Portfolio } from './components/portfolio/Portfolio';
import { Prices } from './components/Prices';
import { Services } from './components/Services';
import { initSmoothScroll, scrollToId } from './lib/scroll';

export default function App() {
  useEffect(() => {
    const cleanup = initSmoothScroll();
    if (location.hash) requestAnimationFrame(() => scrollToId(location.hash.slice(1)));
    return cleanup;
  }, []);

  return (
    <>
      <Header />
      <main id="main">
        <Hero />
        <Advantages />
        <Services />
        <CarBlueprint />
        <Portfolio />
        <Prices />
        <Booking />
        <Contacts />
      </main>
      <Footer />
    </>
  );
}
